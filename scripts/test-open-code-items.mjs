import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { jsx, jsxs, Fragment } from "react/jsx-runtime";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const source = path => readFileSync(path, "utf8");
const load = (path, modules = {}) => {
  const code = ts.transpileModule(source(path), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
  }}).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: name => {
    if (name === "react/jsx-runtime") return {jsx, jsxs, Fragment};
    if (name.endsWith(".png")) return 1;
    if (Object.hasOwn(modules, name)) return modules[name];
    throw new Error("Unexpected require: " + name);
  }}, {filename:path});
  return exports;
};
function flat(element) {
  if (Array.isArray(element)) return element.flatMap(flat);
  if (!element || typeof element !== "object" || !element.props) return [];
  return [element, ...flat(element.props.children)];
}
const theme = load("components/ui/theme.ts").darkTheme;
const state = { checked: false };
const signups = [];
const alerts = [];
let hook = 0;
const values = () => ["Synthetic helper", "test@example.invalid", "DN11", "synthetic-password-long", false, null, null, "walk", state.checked];
const native = Object.fromEntries(["ActivityIndicator","Image","KeyboardAvoidingView","Pressable","ScrollView","Switch","Text","TextInput","View"].map(name => [name,name]));
native.Platform = {OS:"web"};
native.StyleSheet = {create: value => value};
native.Alert = {alert: (...args) => alerts.push(args)};
const {default: SignUp} = load("app/auth/sign-up.tsx", {
  "react": {useMemo: fn => fn(), useState: initial => {
    const i=hook++; const value = values()[i];
    if (i === 8) assert.equal(initial,false,"declaration must start unchecked");
    return [value, () => {}];
  }},
  "react-native": native,
  "expo-router": {router:{replace(){},push(){}}},
  "../../lib/postcodeDistricts": {normalizePostcodeDistrict:x=>x},
  "../../lib/auth": {signUp: async (...args)=>{signups.push(args)}},
  "../../components/ui/Premium": {TrustBanner:"TrustBanner"},
  "../../components/ui/WelcomeVideo": {WelcomeVideo:"WelcomeVideo"},
  "../../components/ui/ThemeProvider": {useTheme:()=>theme,useThemeMode:()=>({mode:"dark",setThemeMode(){}})},
});
function renderSignUp() {
  hook=0; const nodes=flat(SignUp());
  const check=nodes.find(n=>n.props.accessibilityRole==="checkbox");
  const button=nodes.find(n=>n.props.accessibilityRole==="button" && flat(n).some(c=>c.props.children==="Create account"));
  assert.ok(check && button,"signup declaration and button rendered");
  assert.match(check.props.accessibilityLabel,/18 or over.*Terms.*Privacy Notice/);
  return {check,button};
}
let screen=renderSignUp();
assert.equal(screen.check.props.accessibilityState.checked,false);
assert.equal(screen.button.props.disabled,true);
await screen.button.props.onPress();
assert.equal(signups.length,0,"unchecked registration never calls auth");
assert.ok(alerts.some(a=>String(a[1]).includes("18 or over")));
state.checked=true;
screen=renderSignUp();
assert.equal(screen.check.props.accessibilityState.checked,true);
assert.equal(screen.button.props.disabled,false);
await screen.button.props.onPress();
assert.equal(signups.length,1,"checked registration passes existing form");
assert.equal(signups[0].length,5,"no new birth date or ID data sent");
for (const path of ["app/auth/sign-up.tsx","app/app/profile.tsx"]) {
  for (const page of ["terms","privacy","safety","payments"]) assert.ok(source(path).includes('/legal/'+page),path+" "+page);
}
const legal=load("components/legal/legalContent.ts").legalPages;
assert.ok(legal.terms.sections.some(s=>s.includes("18 or over")&&s.includes("does not verify your age")));
assert.ok(legal.payments.sections.some(s=>s.includes("directly between")&&s.includes("does not process or guarantee")));
assert.ok(legal.payments.sections.some(s=>s.includes("Citizens Advice or the DWP")));
assert.ok(legal.privacy.sections.some(s=>s.includes("OpenFreeMap")&&s.includes("IP address")&&s.includes("map area")));
assert.match(source("app/legal/privacy.tsx"),/https:\/\/openfreemap\.org\/privacy\//);
assert.match(source("app/legal/payments.tsx"),/https:\/\/www\.gov\.uk\/universal-credit\/changes-of-circumstances/);
assert.match(source("app/legal/payments.tsx"),/https:\/\/www\.citizensadvice\.org\.uk\/benefits\//);
assert.doesNotMatch(source("app/app/profile.tsx"),/Worker Plus|worker_plus|label="Plan"/);
assert.match(source("app/app/profile.tsx"),/Membership fee.*None/);
assert.match(source("app/app/profile.tsx"),/3 per 24 hours/);
assert.match(source("app/app/job/[id].tsx"),/up to 3 jobs in any 24 hours/);
assert.match(source("lib/applications.ts"),/Everyone can apply to up to 3 jobs in any 24 hours/);
assert.match(source("lib/applications.ts"),/account or application limit may apply/);
assert.doesNotMatch(source("lib/applications.ts"),/daily|try again tomorrow|upgrade/i);

const {MapDataAttribution,OSM_COPYRIGHT_URL} = load("components/jobs/MapDataAttribution.tsx",{
  "expo-router": {Link:"Link"},
  "react-native": {Text:"Text",View:"View"},
  "../ui/ThemeProvider": {useTheme:()=>theme},
});
assert.equal(OSM_COPYRIGHT_URL,"https://www.openstreetmap.org/copyright");
const map=flat(MapDataAttribution({kind:"map",providerCredit:"Provider credit"}));
const link=map.find(n=>n.type==="Link");
assert.equal(link.props.href,OSM_COPYRIGHT_URL);
assert.equal(link.props.accessibilityRole,"link");
assert.match(link.props.accessibilityLabel,/Open Database License/);
assert.ok(link.props.style.fontSize>=12);
assert.ok(map.some(n=>n.props.children==="Provider credit"),"provider attribution is preserved");
assert.ok(flat(MapDataAttribution({kind:"travel"})).some(n=>n.type==="Link"&&n.props.href===OSM_COPYRIGHT_URL));
for(const file of ["components/jobs/StreetBrowseMap.web.tsx","components/jobs/NativeStreetBrowseMap.tsx","components/jobs/BrowseMapBase.tsx","app/app/browse.tsx","app/app/job/[id].tsx"]) {
  assert.match(source(file),/<MapDataAttribution\b/,file+" credit near the results");
}
// Browser-renderable, isolated component preview with a real anchor (no network).
const RenderLink=({href,accessibilityLabel,children,style})=>React.createElement("a",{href,"aria-label":accessibilityLabel,style},children);
const RenderText=({children,style})=>React.createElement("span",{style},children);
const RenderView=({children,style})=>React.createElement("div",{style:{...style,display:"flex",flexDirection:"column"}},children);
const RenderAttribution=load("components/jobs/MapDataAttribution.tsx",{
  "expo-router":{Link:RenderLink},"react-native":{Text:RenderText,View:RenderView},"../ui/ThemeProvider":{useTheme:()=>theme},
}).MapDataAttribution;
const markup=renderToStaticMarkup(React.createElement(RenderAttribution,{kind:"map"}));
assert.match(markup,/href="https:\/\/www\.openstreetmap\.org\/copyright"/);
assert.match(markup,/OpenStreetMap contributors \(ODbL\)/);
console.log("Open code item checks passed: age self-declaration form, payment links, neutral free-user copy and visible linked attribution.");

// Synthetic response from the ordinary application eligibility check; no backend is contacted.
let attemptedWrite=false;
const fakeBackend={
  auth:{getUser:async()=>({data:{user:{id:"fixture-helper"}}})},
  from(name){
    return {select(){return this},eq(){return this},order(){return this},limit(){return this},
      single:async()=>({data:{poster_id:"fixture-poster",status:"open"},error:null}),
      maybeSingle:async()=>({data:null,error:null})};
  },
  rpc:async(name)=>{
    if(name==="can_apply_to_job")return {data:false,error:null};
    attemptedWrite=true;throw new Error("Unexpected write");
  },
};
const apps=load("lib/applications.ts",{"./supabase":{supabase:fakeBackend},"./profiles":{getProfileDisplayNames:async()=>({})}});
await assert.rejects(apps.applyToJob("fixture-job"),/account or application limit may apply/);
assert.equal(attemptedWrite,false,"failed eligibility does not proceed to submit");
console.log("Ordinary eligibility rejection copy passed against a mocked response; actual limit unverified.");

// Opt-in no-key commercial-permitted map candidate; no provider call.
let providerEnvironment = {};
const maps=load("lib/mapProvider.ts",{"./routeAiAgent":{routeAiEnvValue:k=>providerEnvironment[k]}});
assert.equal(maps.getWebMapConfig().provider,"svg");
providerEnvironment={EXPO_PUBLIC_MAP_PROVIDER:"openfreemap",EXPO_PUBLIC_MAP_STYLE_URL:"https://example.invalid/old-style",EXPO_PUBLIC_MAP_API_KEY:"fixture-only"};
let config=maps.getWebMapConfig();
assert.equal(config.provider,"maplibre");
assert.equal(config.styleUrl,"https://tiles.openfreemap.org/styles/liberty");
assert.equal(config.apiKey,null);
assert.equal(maps.isMapLibreWebConfigured(config),true);
const candidateLinks=flat(MapDataAttribution({kind:"map",providerCredit:config.attribution})).filter(n=>n.type==="Link");
for(const url of ["https://www.openstreetmap.org/copyright","https://openfreemap.org/","https://openmaptiles.org/docs/terminology/attribution/"])assert.ok(candidateLinks.some(n=>n.props.href===url));
assert.match(source("components/jobs/RouteQuotes.tsx"),/coverage is regional/);
assert.match(source("components/jobs/RecommendedOptionCard.tsx"),/regional and timetable-based/);
providerEnvironment={EXPO_PUBLIC_MAP_PROVIDER:"maplibre",EXPO_PUBLIC_MAP_STYLE_URL:"https://example.invalid/existing"};
assert.equal(maps.getWebMapConfig().styleUrl,"https://example.invalid/existing");
console.log("Candidate map attribution, fallback and regional travel wording checked.");

// Safety advice should not direct users to copy illegal imagery or waive their rights.
for(const file of ["app/app/job/[id].tsx","app/app/messages/[id].tsx"]) {
 assert.doesNotMatch(source(file),/keep screenshots if unsafe/i);
 assert.match(source(file),/do not save or share illegal imagery/i);
 assert.match(source(file),/call 999/i);
}
assert.ok(legal.safety.sections.some(s=>s.includes("not an emergency service")&&s.includes("999")));
assert.ok(legal.safety.sections.some(s=>s.includes("Do not download, screenshot, save or forward illegal imagery")));
assert.ok(legal.terms.sections.some(s=>s.includes("legal rights are not excluded")));
assert.match(source("app/legal/safety.tsx"),/https:\/\/www\.iwf\.org\.uk\/uk-report\//);
console.log("Safety report wording, emergency guidance, consumer rights and support links checked.");
