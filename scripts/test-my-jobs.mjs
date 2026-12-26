import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { jsx, jsxs } from "react/jsx-runtime";

// Run the screen's handlers with deterministic hook slots and no network.
const source = readFileSync("app/app/my-jobs.tsx", "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const flush = () => new Promise(resolve => setImmediate(resolve));
const job = { id: "sample", title: "Bins", accepted_worker_id: "worker", status: "in_progress" };
let auth, reads = 0, cursor, focus, active = true, fail = false;
const slots = [], calls = [];
const identity = value => value;
const hooks = {
  useState(initial) {
    const index = cursor++;
    if (!(index in slots)) slots[index] = initial;
    return [slots[index], value => { slots[index] = value; }];
  },
  useRef: current => slots[cursor++] ??= { current },
  useMemo: calculate => calculate(),
  useCallback: identity,
  useEffect: effect => { if (!slots[cursor++]) { effect(); slots[cursor - 1] = true; } },
};
function action(name) {
  return async (...args) => {
    calls.push([name, ...args]);
    if (fail) throw Error("Job already changed");
    active = false;
  };
}
const modules = {
  react: hooks, "react/jsx-runtime": { jsx, jsxs },
  "expo-router": { useFocusEffect: effect => { focus = effect; } },
  "react-native": { StyleSheet: { create: identity }, Pressable: "button" },
  "../../components/ui/ThemeProvider": { useTheme: () => ({ colors: {} }) },
  "../../components/ui/Premium": { SignInRequired: "signin", FeedbackNotice: "notice" },
  "../../lib/supabase": { supabase: { auth: { getUser: async () => { reads++; return auth; } } } },
  "../../lib/jobs": { getMyPostedJobs: async () => [], completeJob: action("complete"), withdrawFromJob: action("leave") },
  "../../lib/applications": {
    getMyApplications: async () => active ? [{ id: "app", job_id: job.id, job }] : [],
    getApplicationCountsForJobs: async () => ({}),
  },
};
const screen = {};
new Function("exports", "require", code)(screen, name => modules[name] ?? {});
function render() {
  cursor = 0;
  const nodes = [];
  function visit(node) {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node?.props) return;
    if (typeof node.type === "function") return visit(node.type(node.props));
    nodes.push(node);
    visit(node.props.children);
  }
  visit(screen.default());
  return nodes;
}
const button = label => render().find(n => n.type === "button" && n.props.children?.props?.children === label)?.props.onPress;
const notice = () => render().find(n => n.type === "notice")?.props;
auth = { data: { user: null }, error: { name: "AuthRetryableFetchError" } };
render();
focus();
await flush();
assert.equal(reads, 1);
assert.match(notice().text, /connection/);
auth.error.name = "AuthSessionMissingError";
await button("Try again")();
assert.ok(render().some(n => n.type === "signin"));
auth = { data: { user: { id: "worker" } } };
for (const kind of ["complete", "leave"]) {
  active = true;
  focus();
  await flush();
  const label = kind === "complete" ? "Complete job" : "Leave job";
  const confirm = kind === "complete" ? "Confirm completion" : "Confirm leave";
  button(label)();
  button("Go back")();
  assert.equal(calls.length, 0);
  fail = true;
  button(label)();
  await button(confirm)();
  assert.equal(notice().text, "Job already changed");
  button("Done")();
  calls.length = 0;
  fail = false;
  button(label)();
  const submit = button(confirm);
  await Promise.all([submit(), submit()]);
  await flush();
  assert.deepEqual(calls.splice(0), [kind === "complete" ? [kind, "sample"] : [kind, "sample", "worker"]]);
  assert.equal(notice().type, "success");
  button("Done")();
  assert.equal(button(label), undefined);
}
console.log("My Jobs screen handler tests passed");
