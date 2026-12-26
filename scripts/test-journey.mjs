import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { jsx, jsxs } from "react/jsx-runtime";

const source = path => readFileSync(path, "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));
function load(path, modules = {}, globals = {}) {
  const code = ts.transpileModule(source(path), { compilerOptions: {
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  }}).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: name => modules[name] ?? {}, ...globals }, { filename: path });
  return exports;
}
const budget = load("lib/budget.ts");
for (const [input, price] of [["£7.50",7.5],["0.01",0.01],["2",2],["12.49",12.49],["  £ 5.01 ",5.01],["99999999.99",99999999.99]]) {
  assert.equal(budget.parseBudget(input), price);
}
for (const bad of ["", "0", "0.00", "-2", "5.009", "£", "1e3", "1,500", "0x20", "5 pounds", "100000000"]) {
  assert.equal(budget.parseBudget(bad), null, bad);
}
const draft = load("lib/jobDraft.ts");
const moderation = load("lib/moderation.ts");
const advert = { title: "Local help", description: "Fully insured. Book now. Competitive rates." };
for (let i = 0; i < 6; i++) {
  assert.equal(moderation.scoreBusinessAdRisk(advert).action, "block");
  assert.equal(moderation.scoreBusinessAdRisk({ title: "Walk my dog", description: "One walk near DN11" }).action, "allow");
  assert.equal(moderation.scoreBusinessAdRisk(advert).score, 9);
}
const grass = draft.buildJobDraft("Could someone cut the grass tomorrow 3pm for a tenner?");
assert.equal(grass.budget,"10");
assert.equal(grass.category,"Garden & Outdoor");
assert.ok(grass.preferredTime.endsWith("T15:00"));
assert.equal(draft.buildJobDraft("Pop to the shops for a fiver").category,"Shopping & Errands");
for (const text of ["I'll pay a tenner per trip","I'll pay ten pounds fifty","I can pay five pounds and 50p","I can pay 7 point five"]) assert.equal(draft.inferJobBudget(text),"",text);
for (const detail of ["DN11 8AB","dn118ab","12 Grove Road","a@example.org","07123 456789"]) assert.ok(draft.hasPrivateDetails(detail),detail);
assert.equal(draft.hasPrivateDetails("Collect shopping near DN11"),false);
for (const [description,action] of [["I offer £7.50 for help","allow"],["I offer cleaning services","block"],["Repair a boiler","block"]]) {
  assert.equal(moderation.checkJobSafety({ title:"Local help", description }).action,action);
}
const areas = load("lib/postcodeDistricts.ts");
const urls = [];
let result = {latitude:53, longitude:-1};
const geo = load("lib/geocoding.ts", {"./postcodeDistricts":areas}, {
  setTimeout, clearTimeout, AbortController, fetch:async url => {
    urls.push(url);
    return {ok:true,json:async()=>({result})};
  },
});
await Promise.all(["DN11 8AB","dn11","DN11"].map(geo.geocodePostcodeArea));
await geo.geocodePostcodeArea("DN11");
assert.deepEqual(urls,["https://api.postcodes.io/outcodes/DN11"]);
result = { latitude:91, longitude:0 };
assert.equal(await geo.geocodePostcodeArea("S80"),null);
result = { latitude:53, longitude:0 };
assert.equal((await geo.geocodePostcodeArea("S80")).latitude,53);
assert.equal(urls.length,3);
let error = new Error("offline");
const query = { select(){return this;},eq(){return this;},limit(){return this;}, get error(){return error;},data:null,count:0 };
const reports = load("lib/reports.ts",{"./supabase":{supabase:{from:()=>query}}});
await assert.rejects(reports.hasReported("j","u"),/offline/);
await assert.rejects(reports.getReportCount("j"),/offline/);
error=null;
assert.equal(await reports.hasReported("j","u"),false);
query.data=[{id:"existing"}];
assert.equal(await reports.hasReported("j","u"),true);

const timers = new Map();
const refresh = load("lib/focusedRefresh.ts", {}, {
  setTimeout(fn,ms){timers.set(ms,fn);return ms;},clearTimeout(ms){timers.delete(ms);},
});
let finish;
const calls=[];
const stop=refresh.startFocusedRefresh(initial=>new Promise(resolve=>{ calls.push(initial); finish=resolve; }),4000);
assert.deepEqual(calls,[true]);
assert.equal(timers.size,0);
finish();
await flush();
timers.get(4000)();
stop();
finish();
await flush();
assert.deepEqual(calls,[true,false]);
assert.equal(timers.size,0);
const theme = load("components/ui/theme.ts");
function luminance(hex) {
  return hex.slice(1).match(/../g).reduce((sum,pair,i)=>{
    const c=parseInt(pair,16)/255;
    return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
  },0);
}
for (const {colors} of [theme.darkTheme,theme.lightTheme]) {
  for (const [fg,bg] of [["placeholder","inputBg"],["placeholder","surface"],["subtle","bg"],["subtle","surfaceAlt"],["text","surface"],["accentText","accent"],["dangerText","dangerBg"],["successText","successBg"]]) {
    const a=luminance(colors[fg]), b=luminance(colors[bg]);
    assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,fg+" on "+bg);
  }
}
const detail = source("app/app/job/[id].tsx");
assert.doesNotMatch(detail.slice(detail.indexOf("const loadJobState"),detail.indexOf("function openEditJob")),/setEditBudget\(/);
assert.match(detail,/parseBudget\(editBudget\)/);
assert.match(detail,/checkJobSafety\(changes\)/);
assert.match(detail,/budget_gbp: parsedBudget/);
for (const path of ["app/app/browse.tsx","app/app/job/[id].tsx","app/app/messages/index.tsx","app/app/messages/[id].tsx"]) {
  assert.match(source(path),/useFocusEffect\([\s\S]*startFocusedRefresh\([\s\S]*stop\(\)/);
}
for (const path of ["app/auth/sign-up.tsx","app/app/profile.tsx"]) {
  assert.match(source(path),/normalizePostcodeDistrict\(/);
  assert.match(source(path),/accessibilityLabel="Dark mode"/);
}
assert.match(source("app/auth/sign-up.tsx"),/accessibilityRole="checkbox"/);
assert.match(source("components/ui/Premium.tsx"),/accessibilityLiveRegion/);
assert.match(source("components/ui/AppTextField.tsx"),/accessibilityLabel=\{label\}/);
for(const file of ["components/jobs/ProfitabilityCard.tsx","components/jobs/RecommendedOptionCard.tsx","app/app/browse.tsx"]) {
  assert.match(source(file),/return travel|travel there only/i);
}
// Execute the real form and chat handlers with isolated hook slots and fake network boundaries.
async function screen(path, modules) {
  let cursor, onFocus;
  const slots = [];
  const identity = v => v;
  const hooks = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], v => { slots[i] = typeof v === "function" ? v(slots[i]) : v; }];
    },
    useRef: current => slots[cursor++] ??= {current},
    useCallback: identity, useMemo: fn => fn(),
    useEffect: effect => { const i = cursor++; if (!slots[i]) { slots[i] = true; effect(); } },
  };
  const prefix = path.includes("messages") ? "../../../" : "../../";
  const component = load(path, {
    react:hooks, "react/jsx-runtime":{jsx,jsxs},
    "expo-router":{useFocusEffect:fn=>{onFocus=fn;},router:{replace(){}},useLocalSearchParams:()=>({id:"chat"}),useRouter:()=>({})},
    "react-native":{Platform:{OS:"web"}, StyleSheet:{create:identity}, Alert:{alert(){}}, TextInput:"input",Pressable:"button"},
    [prefix+"components/ui/ThemeProvider"]:{useTheme:()=>theme.lightTheme},
    [prefix+"lib/supabase"]:{supabase:{auth:{getUser:async()=>({data:{user:{id:"u"}}})}}},
    ...modules,
  },{setTimeout,clearTimeout,console}).default;
  function render(){
    cursor=0;
    const nodes=[];
    function walk(node) {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node?.props) return;
      nodes.push(node.props);
      walk(node.props.children);
    }
    walk(component());
    return nodes;
  }
  render();
  const cleanup=onFocus();
  await flush();
  return {render,cleanup,field:label=>render().find(p=>p.accessibilityLabel===label)};
}
const posts=[];
const form = await screen("app/app/post.tsx", {
  "../../lib/jobs":{postJob:async data=>{posts.push(data);return {id:"new"};}},
  "../../lib/budget":budget,"../../lib/jobDraft":draft,"../../lib/moderation":moderation,
  "../../lib/categories":load("lib/categories.ts"),"../../lib/geocoding":geo,
  "../../lib/postcodeDistricts":areas,"../../lib/spam":{checkRepeatPosting:async()=>({action:"allow"})},
});
function set(label,text){form.field(label).onChangeText(text);}
const submit=()=>form.render().find(n=>n.children?.props?.children==="Post job").onPress();
set("Job title","Walk my dog");
set("Job description","Walk my dog near DN11. I can pay 12.50.");
assert.equal(form.field("Budget in GBP").value,"12.5");
set("Job postcode area","dn11 8ab");
set("Budget in GBP","12.555");
await submit();
assert.equal(posts.length,0);
set("Budget in GBP","7.49");
set("Job description","Call 07123 456789");
await submit();
assert.equal(posts.length,0);
set("Job description","Walk my dog for thirty minutes");
set("Preferred time (optional)","31/02/2030 13:00");
await submit();
assert.equal(posts.length,0);
set("Preferred time (optional)","24/12/2030 13:05");
await Promise.all([submit(),submit()]);
assert.equal(posts.length,1);
assert.equal(posts[0].budget_gbp,7.49);
assert.equal(posts[0].postcode,"DN11");
assert.equal(posts[0].preferred_start_at,new Date(2030,11,24,13,5).toISOString());
form.cleanup();
// Exercise moving fields through the real form, persistence helper and detail read.
let storedJob;
const jobs = load("lib/jobs.ts", {
  "./postcodeDistricts": areas,
  "./supabase": { supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u" } } }) },
    from: () => ({
      insert(rows) { storedJob = { ...rows[0], id: "moving" }; return this; },
      select() { return this; }, eq() { return this; },
      single: async () => ({ data: storedJob, error: null }),
      maybeSingle: async () => ({ data: storedJob, error: null }),
    }),
  } },
});
const moving = await screen("app/app/post.tsx", {
  "../../lib/jobs": jobs, "../../lib/budget": budget, "../../lib/jobDraft": draft,
  "../../lib/moderation": moderation, "../../lib/categories": load("lib/categories.ts"),
  "../../lib/geocoding": geo, "../../lib/postcodeDistricts": areas,
  "../../lib/spam": { checkRepeatPosting: async () => ({ action: "allow" }) },
});
moving.field("Job title").onChangeText("Move a sofa");
moving.field("Job description").onChangeText("Help carry a sofa between addresses");
moving.render().find(p => p.accessibilityRole === "radio" && p.children?.props?.children === "Moving / lifting").onPress();
moving.field("Job postcode area").onChangeText("DN11");
moving.field("Budget in GBP").onChangeText("35");
moving.field("Collection postcode area").onChangeText("dn11 8ab");
moving.field("Delivery postcode area").onChangeText("s80 1aa");
await moving.render().find(p => p.children?.props?.children === "Post job").onPress();
const saved = await jobs.getJob("moving");
assert.equal(saved.description, "Help carry a sofa between addresses\n\nCollection area: DN11\nDelivery area: S80");
assert.equal(saved.budget_gbp, 35);
await assert.rejects(jobs.postJob({ title: "Move", description: "Sofa", budget_gbp: 35, postcode: "DN11", urgency: "Flexible", collectionPostcode: "DN11" }), /collection and delivery/);
moving.cleanup();
let active=true;
const sent=[];
const chat=await screen("app/app/messages/[id].tsx",{
  "../../../lib/focusedRefresh":refresh,
  "../../../lib/blocks":{getContactBlockState:async()=>({blockedByMe:false,contactRestricted:false})},
  "../../../lib/messaging":{
    getConversation:async()=>({id:"chat",poster_id:"u",worker_id:"worker",job_id:"job",job:{title:"Bins"}}),
    getMessages:async()=>[],getConversationLifecycle:()=>({isActive:active}),
    sendMessage:async(id,_,text)=>{sent.push([id,text]);return {id:"msg"};},
  },
});
chat.field("Message").onChangeText("  Hello  ");
const send=chat.field("Send message").onPress;
await Promise.all([send(),send()]);
assert.deepEqual(sent,[["chat","Hello"]]);
chat.field("Message").onChangeText("closed");
active=false;
await chat.field("Message").onSubmitEditing();
assert.equal(sent.length,1);
chat.cleanup();
console.log("Journey tests passed, including exact prices, privacy, chat, contrast and refresh behaviour.");
