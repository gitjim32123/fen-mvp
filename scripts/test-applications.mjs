import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";

const calls = [];
const expectedApplication = {
  id: "application-newest",
  job_id: "job-1",
  worker_id: "worker-1",
  status: "applied",
};

const query = {
  select(value) {
    calls.push(["select", value]);
    return this;
  },
  eq(column, value) {
    calls.push(["eq", column, value]);
    return this;
  },
  order(column, options) {
    calls.push(["order", column, options]);
    return this;
  },
  limit(value) {
    calls.push(["limit", value]);
    return this;
  },
  async maybeSingle() {
    calls.push(["maybeSingle"]);
    return { data: expectedApplication, error: null };
  },
};

const supabase = {
  auth: {
    async getUser() {
      return { data: { user: { id: "worker-1" } } };
    },
  },
  from(table) {
    calls.push(["from", table]);
    return query;
  },
};

const sourcePath = resolve("lib/applications.ts");
const source = readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText;
const sandbox = {
  exports: {},
  module: { exports: {} },
  require(name) {
    if (name === "./supabase") return { supabase };
    if (name === "./profiles") return { getProfileDisplayNames: async () => ({}) };
    throw new Error(`Unexpected require: ${name}`);
  },
};
sandbox.module.exports = sandbox.exports;
vm.runInNewContext(compiled, sandbox, { filename: sourcePath });

const result = await sandbox.module.exports.getMyApplicationForJob("job-1");
assert.deepEqual(result, expectedApplication);
assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
  ["from", "applications"],
  ["select", "*"],
  ["eq", "job_id", "job-1"],
  ["eq", "worker_id", "worker-1"],
  ["order", "created_at", { ascending: false }],
  ["order", "id", { ascending: false }],
  ["limit", 1],
  ["maybeSingle"],
]);

console.log("Application query tests passed.");
