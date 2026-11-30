import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
function load(path, overrides, globals={}) {
 const exports={};const sandbox={exports,module:{exports},require:n=>{if(n in overrides)return overrides[n];throw Error(n);},...globals};
 vm.runInNewContext(ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,sandbox);
 return sandbox.module.exports;
}
const messaging=load('lib/messaging.ts',{'./supabase':{supabase:{}},'./profiles':{getProfileDisplayNames:async()=>({})}});
const chat={poster_id:'poster',worker_id:'worker',is_archived:false,job:{status:'held',accepted_worker_id:'worker'}};
assert.equal(messaging.getConversationLifecycle(chat,'stranger').isActive,false);
for(const user of ['poster','worker'])assert.equal(messaging.getConversationLifecycle(chat,user).isActive,true);
for(const status of ['open','completed','cancelled'])assert.equal(messaging.getConversationLifecycle({...chat,job:{...chat.job,status}},'worker').isActive,false);
assert.equal(messaging.getConversationLifecycle({...chat,is_archived:true},'poster').isActive,false);
assert.equal(messaging.getConversationLifecycle({...chat,job:{...chat.job,accepted_worker_id:'replacement'}},'worker').isActive,false);
let insertCount=0;
const query={select(){return this;},eq(){return this;},single:async()=>({data:{...chat,job_id:'correct-job',poster:{display_name:'P'},worker:{display_name:'W'}},error:null})};
const sending=load('lib/messaging.ts',{'./supabase':{supabase:{
 auth:{getUser:async()=>({data:{user:{id:'poster'}}})},
 from:()=>({...query,insert(){insertCount++;return this;}}),
}},'./profiles':{getProfileDisplayNames:async()=>({})}});
await assert.rejects(sending.sendMessage('conversation','wrong-job','hello'),/does not belong/);
assert.equal(insertCount,0);
const removed=[];let uploads=0;
const fakeSupabase = {
 auth: {getUser: async()=>({data:{user:{id:'owner'}}})},
 storage: {from: ()=>({
  upload: async()=>({error:++uploads===2?Error('upload failure'):null}),
  remove: async paths=>{removed.push(...paths);return {};},
 })},
};
const photos=load('lib/jobPhotos.ts',{'./supabase':{supabase:fakeSupabase}},
 {fetch:async()=>({ok:true,blob:async()=>({})})});
await assert.rejects(photos.uploadJobPhotos('job',['one.jpg','two.jpg']),/upload failure/);
assert.equal(removed.length,1);assert.ok(removed[0].startsWith('owner/job/'));
assert.equal((await photos.uploadJobPhotos('job',[])).length,0);
console.log('Messaging lifecycle and partial photo upload cleanup tests passed.');
