import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";

function loadJobs(supabase) {
  const sourcePath = resolve("lib/jobs.ts");
  const source = readFileSync(sourcePath, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const sandbox = {
    exports: {},
    module: { exports: {} },
    require(name) {
      if (name === "./supabase") return { supabase };
      if (name === "./postcodeDistricts") {
        return { isValidPostcodeDistrict: () => true, normalizePostcodeDistrict: (value) => value };
      }
      throw new Error(`Unexpected require: ${name}`);
    },
  };
  sandbox.module.exports = sandbox.exports;
  vm.runInNewContext(compiled, sandbox, { filename: sourcePath });
  return sandbox.module.exports;
}

function jobQuery(currentJob, completedJob, calls) {
  let mode = "select";
  return {
    select(fields) {
      calls.push(["select", fields]);
      return this;
    },
    update(values) {
      mode = "update";
      calls.push(["update", values]);
      return this;
    },
    eq(column, value) {
      calls.push(["eq", column, value]);
      return this;
    },
    async maybeSingle() {
      calls.push(["maybeSingle", mode]);
      return { data: mode === "update" ? completedJob : currentJob, error: null };
    },
  };
}

{
  const calls = [];
  const reopened = { id: "job-1", status: "open", accepted_worker_id: null };
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: "poster-1" } } }) },
    rpc: async (name, args) => {
      calls.push(["rpc", name, args]);
      return { data: [reopened], error: null };
    },
    from() {
      throw new Error("Reopen must not use a non-atomic table-update fallback.");
    },
  };
  const result = await loadJobs(supabase).reopenJob("job-1");
  assert.equal(result, reopened);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ["rpc", "reopen_job_with_application_reset", { p_job_id: "job-1" }],
  ]);
}

{
  const rpcError = new Error("RPC unavailable");
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: "poster-1" } } }) },
    rpc: async () => ({ data: null, error: rpcError }),
    from() {
      throw new Error("Reopen must not fall back after an RPC error.");
    },
  };
  await assert.rejects(loadJobs(supabase).reopenJob("job-1"), /RPC unavailable/);
}

{
  const calls = [];
  const currentJob = {
    id: "job-1",
    poster_id: "poster-1",
    accepted_worker_id: "worker-1",
    status: "in_progress",
  };
  const completed = { ...currentJob, status: "completed" };
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: "worker-1" } } }) },
    from(table) {
      calls.push(["from", table]);
      return jobQuery(currentJob, completed, calls);
    },
    async rpc(name, args) {
      calls.push(["rpc", name, args]);
      return { data: [completed], error: null };
    },
  };
  const result = await loadJobs(supabase).completeJob("job-1");
  assert.equal(result, completed);
  assert.equal(calls.some(([name]) => name === "update"), false);
  assert.equal(calls.some((call) => call[0] === "rpc" && call[1] === "complete_job_as_worker"), true);
}

{
  const calls = [];
  const currentJob = {
    id: "job-1",
    poster_id: "poster-1",
    accepted_worker_id: "worker-1",
    status: "in_progress",
  };
  const completed = { ...currentJob, status: "completed" };
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: "poster-1" } } }) },
    from(table) {
      calls.push(["from", table]);
      return jobQuery(currentJob, completed, calls);
    },
    rpc() {
      throw new Error("Poster completion must preserve the existing table-update path.");
    },
  };
  const result = await loadJobs(supabase).completeJob("job-1");
  assert.equal(result, completed);
  assert.equal(calls.some(([name, values]) => name === "update" && values.status === "completed"), true);
  assert.equal(calls.some((call) => call[0] === "eq" && call[1] === "status" && call[2] === "in_progress"), true);
}

{
  const calls = [];
  const currentJob = {
    id: "job-1",
    poster_id: "poster-1",
    accepted_worker_id: "worker-1",
    status: "in_progress",
  };
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: "other-1" } } }) },
    from(table) {
      calls.push(["from", table]);
      return jobQuery(currentJob, null, calls);
    },
    rpc() {
      throw new Error("Unauthorized completion must not call the RPC.");
    },
  };
  await assert.rejects(
    loadJobs(supabase).completeJob("job-1"),
    /Only the poster or selected worker/
  );
  assert.equal(calls.some(([name]) => name === "update"), false);
}

console.log("Job lifecycle client tests passed.");
