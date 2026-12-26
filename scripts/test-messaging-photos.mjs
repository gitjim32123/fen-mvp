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
// Restore only an archived conversation belonging to the current active assignment.
let currentUser = 'worker', status = 'held', selectedWorker = 'worker', restoreError = null, restoredMissing = false;
let restores = 0, archived = true;
const restoreFilters = [];
const restoring = load('lib/messaging.ts', {
 './supabase': {supabase: {
  auth: {getUser: async()=>({data:{user:currentUser ? {id:currentUser} : null},error:null})},
  from: ()=>{
   let updating = false;
   const row=()=>({id:'conversation',job_id:'job',poster_id:'poster',worker_id:'worker',is_archived:archived,
    poster:{display_name:'P'},worker:{display_name:'W'},job:{status,accepted_worker_id:selectedWorker}});
   return {
    select(){return this;},eq(...args){restoreFilters.push(args);return this;},or(value){restoreFilters.push(['or',value]);return this;},
    update(values){assert.equal(values.is_archived,false);updating=true;restores++;return this;},
    single:async()=>({data:row(),error:null}),
    maybeSingle:async()=>{
     if(updating && restoreError)return {data:null,error:restoreError};
     if(updating && restoredMissing)return {data:null,error:null};
     if(updating)archived=false;
     return {data:row(),error:null};
    },
   };
  },
 }}, './profiles':{getProfileDisplayNames:async()=>({})},
});
for(const actor of ['poster','worker']) {
 currentUser=actor;
 for(const state of ['held','confirm_pending','in_progress']) {
  status=state;archived=true;
  const result=await restoring.createOrOpenConversation('job','poster','worker');
  assert.equal(restoring.getConversationLifecycle(result,actor).isActive,true);
 }
}
const successfulRestores=restores;
for(const state of ['open','completed','cancelled']) {
 status=state;archived=true;
 assert.equal((await restoring.createOrOpenConversation('job','poster','worker')).is_archived,true);
}
status='held';selectedWorker='replacement';
await restoring.createOrOpenConversation('job','poster','worker');
selectedWorker='worker';currentUser='stranger';
await restoring.createOrOpenConversation('job','poster','worker');
assert.equal(restores,successfulRestores);
currentUser=null;
await assert.rejects(restoring.createOrOpenConversation('job','poster','worker'),/Not signed in/);
currentUser='worker';restoreError=Error('restore failed');
await assert.rejects(restoring.createOrOpenConversation('job','poster','worker'),/restore failed/);
restoreError=null;restoredMissing=true;
await assert.rejects(restoring.createOrOpenConversation('job','poster','worker'),/Could not reopen/);
assert.ok(restoreFilters.some(([name,value])=>name==='or' && value==='poster_id.eq.worker,worker_id.eq.worker'));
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
