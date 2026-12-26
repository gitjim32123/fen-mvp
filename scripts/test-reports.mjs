import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { jsx, jsxs } from "react/jsx-runtime";

function load(file, modules) {
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
  }}).outputText;
  const exports = {};
  vm.runInNewContext(code, {exports, require: name => {
    assert.ok(name in modules, name); return modules[name];
  }});
  return exports;
}
const rows = [];
const reports = load("lib/reports.ts", {"./supabase": {supabase: {from: () => ({insert: async values => { rows.push(...values); return {error: null}; }})}}});
const reason = reports.REPORT_REASONS[0];
await reports.submitReport({jobId:"synthetic",reporterId:"fixture",reason,details:"First safe concern"});
await reports.submitReport({jobId:"synthetic",reporterId:"fixture",reason,details:"Later safe concern"});
assert.equal(rows.length,2,"a later incident must issue a new insert");
await assert.rejects(reports.submitReport({jobId:"synthetic",reporterId:"fixture",reason:""}), /Choose/);
await assert.rejects(reports.submitReport({jobId:"synthetic",reporterId:"fixture",reason,details:"a".repeat(2201)}), /2,000/);
let state=[], refs=[], index=0, refIndex=0, sent=[], closeCount=0, success=false, pending;
const theme=load("components/ui/theme.ts",{}).darkTheme;
const {default: Form} = load("components/legal/ReportForm.tsx", {
  "react/jsx-runtime": {jsx,jsxs},
  "react": {useMemo: fn=>fn(),useState: initial=>{ const i=index++; if(!(i in state))state[i]=initial;return [state[i],value=>state[i]=value]; }, useRef: initial=>{const i=refIndex++;return refs[i]??(refs[i]={current:initial});}},
  "react-native": {...Object.fromEntries(["Modal","Pressable","ScrollView","Text","View"].map(x=>[x,x])),StyleSheet:{create:x=>x}},
  "../../lib/reports": reports,
  "../ui/AppTextField": {default:"AppTextField"},
  "../ui/ThemeProvider": {useTheme:()=>theme},
});
function flatten(n){if(Array.isArray(n))return n.flatMap(flatten);if(!n?.props)return [];return [n,...flatten(n.props.children)];}
function render(){index=refIndex=0;return flatten(Form({visible:true,onClose:()=>closeCount++,onSubmit:async (...args)=>{sent.push(args);if(pending)await pending;return success;}}));}
const findSend=nodes=>nodes.find(n=>n.type==="Pressable"&&flatten(n).some(c=>c.props.children==="Send report"));
let nodes=render();await findSend(nodes).props.onPress();assert.equal(sent.length,0);
nodes=render();assert.ok(nodes.some(n=>n.props.accessibilityRole==="alert"));
nodes.find(n=>n.props.accessibilityRole==="radio").props.onPress();
nodes=render();nodes.find(n=>n.type==="AppTextField").props.onChangeText("Safe synthetic context");
nodes=render();await findSend(nodes).props.onPress();assert.equal(closeCount,0,"failure keeps form open");
nodes=render();assert.equal(nodes.find(n=>n.type==="AppTextField").props.value,"Safe synthetic context");
success=true;let resolve;pending=new Promise(r=>resolve=r);nodes=render();const send=findSend(nodes).props.onPress;
const first=send();await send();assert.equal(sent.length,2,"double press does not duplicate in-flight report");resolve();await first;
assert.equal(closeCount,1);nodes=render();assert.equal(nodes.find(n=>n.type==="AppTextField").props.value,"");
for (const file of ["app/app/job/[id].tsx","app/app/messages/[id].tsx"]) {
  const source=fs.readFileSync(file,"utf8");assert.ok(source.includes("<ReportForm"));assert.ok(!source.includes("alreadyReported"));
}
console.log("Report tests passed: distinct concerns, validation, category/context form, retry preservation and duplicate-click guard.");
