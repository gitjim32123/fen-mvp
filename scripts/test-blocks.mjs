import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {jsx,jsxs} from 'react/jsx-runtime';
function load(file,modules){
 const exports={};const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 vm.runInNewContext(code,{exports,require:name=>{assert.ok(name in modules,name);return modules[name];}});return exports;
}
let actor='worker', own=false, restricted=false, duplicate=false, failure=null, writes=[];
const client={auth:{getUser:async()=>({data:{user:actor?{id:actor}:null},error:null})},rpc:async()=>({data:restricted,error:failure}),from:()=>{
 let operation='read';const filters=[];
 const q={select(){return q;},eq(...args){filters.push(args);return q;},
  async maybeSingle(){return {data:own?{id:'block'}:null,error:failure};},
  async insert(rows){writes.push(rows);if(!duplicate){own=true;restricted=true;}return {error:duplicate?{code:'23505'}:failure};},
  delete(){operation='delete';return q;},
  then(resolve){assert.equal(operation,'delete');assert.ok(filters.some(([k,v])=>k==='blocker_id'&&v==='worker'));own=false;return Promise.resolve({error:failure}).then(resolve);},
 };return q;
}};
const blocks=load('lib/blocks.ts',{'./supabase':{supabase:client}});
assert.equal((await blocks.getContactBlockState('poster')).contactRestricted,false);
assert.equal((await blocks.blockPerson('poster')).blockedByMe,true);
duplicate=true;assert.equal((await blocks.blockPerson('poster')).blockedByMe,true);duplicate=false;
assert.equal((await blocks.unblockPerson('poster')).contactRestricted,true,'removing own block does not falsely clear reciprocal restriction');
actor=null;await assert.rejects(blocks.blockPerson('poster'),/Sign in/);actor='worker';
await assert.rejects(blocks.blockPerson('worker'),/another person/);
failure=new Error('offline');await assert.rejects(blocks.getContactBlockState('poster'),/offline/);failure=null;

const conversation={id:'chat',job_id:'job',poster_id:'poster',worker_id:'worker',is_archived:false,poster:{display_name:'Poster'},worker:{display_name:'Helper'},job:{title:'Synthetic task',status:'held',accepted_worker_id:'worker'}};
const lifecycle=load('lib/messaging.ts',{'./supabase':{supabase:{}},'./profiles':{getProfileDisplayNames:async()=>({})}}).getConversationLifecycle;
let states=[],refs=[],si=0,ri=0,confirmation=null,blockCalls=0,sendCalls=0;
const theme=load('components/ui/theme.ts',{}).darkTheme;
const initial=[[],false,false,'Safe draft','worker',conversation,null,null,null,false,false,{blockedByMe:false,contactRestricted:false},false,false];
const native=Object.fromEntries(['ActivityIndicator','FlatList','KeyboardAvoidingView','Pressable','Text','TextInput','View'].map(x=>[x,x]));
const {default: Screen}=load('app/app/messages/[id].tsx',{
 'react/jsx-runtime':{jsx,jsxs},'react':{useMemo:f=>f(),useCallback:f=>f,useEffect:f=>f(),useState:()=>{const i=si++;if(!(i in states))states[i]=initial[i];return [states[i],v=>states[i]=typeof v==='function'?v(states[i]):v];},useRef:v=>{const i=ri++;return refs[i]??(refs[i]={current:v});}},
 'react-native':{...native,Alert:{alert(){}},Platform:{OS:'web'},StyleSheet:{create:x=>x}},
 'expo-router':{useFocusEffect(){},useLocalSearchParams:()=>({id:'chat'}),useRouter:()=>({back(){},push(){}})},
 '../../../components/legal/ReportForm':{default:'ReportForm'},'../../../lib/confirmAction':{confirmAction:c=>confirmation=c},
 '../../../lib/blocks':{getContactBlockState:async()=>({blockedByMe:false,contactRestricted:false}),blockPerson:async()=>{blockCalls++;return {blockedByMe:true,contactRestricted:true};},unblockPerson:async()=>({blockedByMe:false,contactRestricted:false})},
 '../../../lib/focusedRefresh':{startFocusedRefresh:()=>()=>{}},
 '../../../lib/messaging':{getConversationLifecycle:lifecycle,getConversation:async()=>conversation,getMessages:async()=>[],sendMessage:async()=>{sendCalls++;}},
 '../../../lib/reports':{submitReport:async()=>{}},'../../../lib/supabase':{supabase:{}},
 '../../../components/ui/Premium':{FeedbackNotice:'FeedbackNotice',LoadingState:'LoadingState',SignInRequired:'SignInRequired'},'../../../components/ui/ThemeProvider':{useTheme:()=>theme},
});
function flat(n){if(Array.isArray(n))return n.flatMap(flat);if(!n?.props)return [];return [n,...flat(n.props.children)];}
function render(){si=ri=0;return flat(Screen());}
let nodes=render();nodes.find(n=>n.props.accessibilityLabel==='Block person').props.onPress();
assert.equal(blockCalls,0,'opening confirmation never writes');assert.match(confirmation.message,/does not cancel an active job/);
await confirmation.onConfirm();assert.equal(blockCalls,1);nodes=render();
assert.ok(nodes.some(n=>n.props.accessibilityLabel==='Unblock person'));
assert.ok(nodes.some(n=>n.type==='ReportForm'),'history/report controls retained while blocked');
assert.ok(nodes.some(n=>n.type==='FeedbackNotice'&&/Contact is restricted/.test(n.props.text||'')));
assert.equal(nodes.find(n=>n.type==='TextInput').props.editable,false,'blocked composer is read-only');
assert.equal(sendCalls,0);
states[11]=null;nodes=render();
assert.equal(nodes.find(n=>n.type==='TextInput').props.editable,false,'unknown restriction status pauses sending');
assert.ok(nodes.some(n=>n.type==='ReportForm'),'unknown status does not hide reporting');
assert.ok(nodes.some(n=>n.type==='FeedbackNotice'&&/could not be checked/.test(n.props.text||'')));
console.log('Blocking tests passed: caller identity, idempotent block, reciprocal restriction, failures, confirmation, retained reports and read-only chat.');
