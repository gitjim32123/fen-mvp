import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";

const lifecycleBoundaryMigration = readFileSync(
  resolve("supabase/migrations/20260902185346_enforce_lifecycle_rpc_boundaries.sql"),
  "utf8"
);

assert.match(lifecycleBoundaryMigration, /drop policy if exists "applications insertable by worker"/i);
assert.match(lifecycleBoundaryMigration, /drop policy if exists "applications_insert_worker"/i);
assert.match(lifecycleBoundaryMigration, /drop policy if exists "applications updateable by worker or poster"/i);
assert.match(lifecycleBoundaryMigration, /drop policy if exists "messages_insert_participants"/i);
assert.match(lifecycleBoundaryMigration, /drop policy if exists "messages_insert_requires_active_job"/i);
assert.match(lifecycleBoundaryMigration, /jobs_worker_only_completion_guard/i);
assert.match(lifecycleBoundaryMigration, /auth\.uid\(\) is distinct from old\.accepted_worker_id/i);

const jobDetailSource = readFileSync(resolve("app/app/job/[id].tsx"), "utf8");
assert.match(jobDetailSource, /\{isSelectedWorker && \(job as any\)\?\.status === "in_progress"/);
assert.doesNotMatch(jobDetailSource, /\{\(isPoster \|\| isSelectedWorker\).*status === "in_progress"/);

const myJobsSource = readFileSync(resolve("app/app/my-jobs.tsx"), "utf8");
assert.match(
  myJobsSource,
  /onComplete=\{job\?\.status === "in_progress" \? \(\) => handleCompleteActiveJob\(job\)/
);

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
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: "poster-1" } } }) },
    from(table) {
      calls.push(["from", table]);
      return jobQuery(currentJob, null, calls);
    },
    rpc() {
      throw new Error("Poster completion must not call the worker RPC.");
    },
  };
  await assert.rejects(loadJobs(supabase).completeJob("job-1"), /Only the selected worker/);
  assert.equal(calls.some(([name]) => name === "update"), false);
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
    /Only the selected worker/
  );
  assert.equal(calls.some(([name]) => name === "update"), false);
}

for (const supplied of [undefined, false, true]) {
  let inserted;
  const query = {
    insert(rows) { inserted = rows[0]; return this; },
    select() { return this; },
    async single() { return { data: { id: "new-job" }, error: null }; },
  };
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: "poster-1" } } }) },
    from: () => query,
  };
  await loadJobs(supabase).postJob({
    title: "Test", description: "Test", budget_gbp: 10, postcode: "S80",
    urgency: "Flexible", tools_supplied: supplied,
  });
  assert.equal(inserted.tools_supplied, supplied ?? false);
}

{
  const calls = [];
  const job = { accepted_worker_id: "worker", status: "held" };
  const api = loadJobs({
    auth: { getUser: async () => ({ data: { user: { id: "worker" } } }) },
    from: () => jobQuery(job, null, calls),
    rpc: async (name, args) => {
      calls.push(["rpc", name, args.p_job_id]);
      return { data: "reopened", error: null };
    },
  });
  await assert.rejects(api.withdrawFromJob("sample", "other"), /selected worker/);
  await api.withdrawFromJob("sample", "worker");
  assert.deepEqual(calls.filter(([op]) => op === "rpc"), [["rpc", "withdraw_worker_from_job", "sample"]]);
  assert.equal(calls.filter(([op]) => op === "maybeSingle").length, 1);
  job.status = "completed";
  await assert.rejects(api.withdrawFromJob("sample", "worker"), /current state/);
}

console.log("Job lifecycle client tests passed.");
