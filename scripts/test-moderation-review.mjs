import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {jsx,jsxs} from 'react/jsx-runtime';
function load(file,modules={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:n=>{assert.ok(n in modules,n);return modules[n];}});return exports;}
let requests=[],serverError=null;
const review=load('lib/moderationReview.ts',{'./supabase':{supabase:{rpc:async(name,args)=>{requests.push([name,args]);return {data:name==='can_moderate'?false:name==='moderate_report'?'action-reference':[],error:serverError};}}}});
assert.equal(await review.canModerate(),false);await assert.rejects(review.reviewReport('report','review','short'),/safe reason/);
const before=requests.length;await assert.rejects(review.reviewReport('report','unsupported','A safe synthetic reason'),/review action/);assert.equal(requests.length,before);
await review.reviewReport('report','record_appeal','  Synthetic appeal received  ');assert.equal(requests.at(-1)[1].p_note,'Synthetic appeal received');
serverError=new Error('denied');await assert.rejects(review.getModerationQueue(),/denied/);serverError=null;
const theme=load('components/ui/theme.ts').darkTheme;
const row={id:'report',job_id:'job',target_user_id:'worker',reason:'Other',details:'Benign fixture',status:'open',created_at:'',job_title:'Synthetic review job',target_name:'Synthetic helper'};
const flat=n=>Array.isArray(n)?n.flatMap(flat):!n?.props?[]:[n,...flat(n.props.children)];
async function screen(authorised){
 let states=[],refs=[],si=0,ri=0,effected=false,confirmation=null,queueCalls=0,actions=[],failLog=false;
 const {default: Screen}=load('app/app/moderation.tsx',{
  'react/jsx-runtime':{jsx,jsxs},'react':{useMemo:f=>f(),useCallback:f=>f,useState:v=>{const i=si++;if(!(i in states))states[i]=v;return [states[i],x=>states[i]=x];},useRef:v=>{const i=ri++;return refs[i]??(refs[i]={current:v});},useEffect:f=>{if(!effected){effected=true;f();}}},
  'react-native':{Pressable:'Pressable',ScrollView:'ScrollView',Text:'Text',View:'View',StyleSheet:{create:x=>x}},'expo-router':{router:{back(){}}},
  '../../lib/supabase':{supabase:{auth:{getUser:async()=>({data:{user:{id:authorised?'owner':'ordinary'}}})}}},
  '../../lib/moderationReview':{...review,canModerate:async()=>authorised,getModerationQueue:async()=>{queueCalls++;return [row];},getModerationActivity:async()=>{if(failLog)throw Error('offline');return actions.map((a,i)=>({id:String(i),action:a.action,note:a.note}));},reviewReport:async(id,action,note)=>{actions.push({id,action,note});return 'action';}},
  '../../lib/confirmAction':{confirmAction:c=>confirmation=c},'../../components/ui/Premium':{Card:'Card',FeedbackNotice:'FeedbackNotice',LoadingState:'LoadingState'},
  '../../components/ui/AppTextField':{default:'AppTextField'},'../../components/ui/ThemeProvider':{useTheme:()=>theme},
 });
 const render=()=>{si=ri=0;return flat(Screen());};const flush=()=>new Promise(r=>setTimeout(r,0));
 render();await flush();return {render,flush,actions,get queueCalls(){return queueCalls;},get confirmation(){return confirmation;},set failLog(v){failLog=v;}};
}
const ordinary=await screen(false);assert.equal(ordinary.queueCalls,0,'ordinary screen never requests private queue');assert.ok(ordinary.render().some(n=>n.type==='FeedbackNotice'&&/authorised moderator/.test(n.props.text)));
const owner=await screen(true);let nodes=owner.render();
const button=(nodes,label)=>nodes.find(n=>n.type==='Pressable'&&flat(n).some(c=>c.props.children===label));
button(nodes,'Synthetic review job').props.onPress();await owner.flush();nodes=owner.render();
nodes.find(n=>n.type==='AppTextField').props.onChangeText('Synthetic recorded safety review.');nodes=owner.render();
button(nodes,'Restrict reported account').props.onPress();assert.equal(owner.actions.length,0,'confirmation required before moderation action');
await owner.confirmation.onConfirm();assert.equal(owner.actions.length,1);assert.equal(owner.actions[0].action,'restrict_account');
owner.failLog=true;button(owner.render(),'Synthetic review job').props.onPress();await owner.flush();nodes=owner.render();assert.equal(button(nodes,'Restrict reported account').props.disabled,true,'missing action log prevents further decisions');
assert.match(fs.readFileSync('app/app/_layout.tsx','utf8'),/name="moderation" options=\{\{ href: null \}\}/);
console.log('Moderation review tests passed: input validation, server errors, role gate, no ordinary queue read, confirmation and action-log failure safety.');
