import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";

const expoConstants = { default: { expoConfig: { extra: {} } } };
const sharedProcess = { env: {} };

function loadTsModule(path, overrides = {}) {
  const sourcePath = resolve(path);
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
    process: sharedProcess,
    fetch: undefined,
    require: (name) => {
      if (overrides[name]) return overrides[name];
      if (name === "expo-constants") return expoConstants;
      throw new Error(`Unexpected require: ${name}`);
    },
  };
  sandbox.module.exports = sandbox.exports;
  vm.runInNewContext(compiled, sandbox, { filename: sourcePath });
  return sandbox;
}

const routeAiAgentSandbox = loadTsModule("lib/routeAiAgent.ts");
const sandbox = loadTsModule("lib/profitability.ts", {
  "./routeAiAgent": routeAiAgentSandbox.module.exports,
});
const profitability = sandbox.module.exports;

assert.equal(profitability.isProfitabilityEnabled(), false);
sharedProcess.env.EXPO_PUBLIC_ENABLE_PROFITABILITY = "true";
assert.equal(profitability.isProfitabilityEnabled(), true);
sharedProcess.env.EXPO_PUBLIC_ENABLE_PROFITABILITY = "";
expoConstants.default.expoConfig.extra.ENABLE_PROFITABILITY = true;
assert.equal(profitability.isProfitabilityEnabled(), true);

assert.equal(profitability.getProfitabilityTaskDurationMinutes(), null);
sharedProcess.env.EXPO_PUBLIC_PROFITABILITY_TASK_DURATION_MINUTES = "45";
assert.equal(profitability.getProfitabilityTaskDurationMinutes(), 45);

assert.equal(profitability.mapTransportModeToProfitabilityMode("walk"), "walk");
assert.equal(profitability.mapTransportModeToProfitabilityMode("cycle"), "bicycle");
assert.equal(profitability.mapTransportModeToProfitabilityMode("drive"), "car");
assert.equal(profitability.mapTransportModeToProfitabilityMode("public_transport"), "bus");
assert.equal(profitability.mapTransportModeToProfitabilityMode("unspecified"), null);

const stableRequestKey = profitability.buildProfitabilityRequestKey({
  jobId: "job-1",
  originLat: 53.5000001,
  originLon: -1.1000001,
  destinationLat: 53.6,
  destinationLon: -1.2,
  startsAt: "2026-06-20T17:00:00Z",
  jobPricePence: 2000,
  taskDurationMinutes: 60,
  mode: "bus",
});
assert.equal(
  stableRequestKey,
  profitability.buildProfitabilityRequestKey({
    jobId: "job-1",
    originLat: 53.5000002,
    originLon: -1.1000002,
    destinationLat: 53.6,
    destinationLon: -1.2,
    startsAt: "2026-06-20T17:00:00Z",
    jobPricePence: 2000,
    taskDurationMinutes: 60,
    mode: "bus",
  })
);
assert.notEqual(
  stableRequestKey,
  profitability.buildProfitabilityRequestKey({
    jobId: "job-2",
    originLat: 53.5000001,
    originLon: -1.1000001,
    destinationLat: 53.6,
    destinationLon: -1.2,
    startsAt: "2026-06-20T17:00:00Z",
    jobPricePence: 2000,
    taskDurationMinutes: 60,
    mode: "bus",
  })
);

assert.equal(profitability.formatPence(2000), "\u00A320.00");
assert.equal(profitability.formatPence(250), "\u00A32.50");
assert.equal(profitability.formatPence(null), "Unavailable");
assert.equal(profitability.formatHourlyRate(1420), "\u00A314.20/hr");
assert.equal(profitability.formatHourlyRate(null), "Unavailable");
assert.equal(profitability.formatSecondsAsMinutes(18 * 60), "18 min");
assert.equal(profitability.formatSecondsAsMinutes(null), "Unavailable");

assert.equal(
  profitability.profitabilityStatusLabel({ status: "available", confidence: "HIGH" }),
  "High confidence"
);
assert.equal(
  profitability.profitabilityStatusLabel({ status: "partial", confidence: "MEDIUM" }),
  "Partial"
);
assert.equal(
  profitability.profitabilityStatusLabel({ status: "unavailable", confidence: "UNAVAILABLE" }),
  "Unavailable"
);

let capturedRequest = null;
sharedProcess.env.EXPO_PUBLIC_ROUTE_AI_AGENT_BASE_URL = "http://localhost:8000";
sandbox.fetch = async (url, options) => {
  capturedRequest = { url, options };
  return {
    ok: true,
    json: async () => ({
      status: "available",
      recommendation: "accept",
      job_price_pence: 2000,
      travel_cost_pence: 250,
      net_earnings_pence: 1750,
      task_duration_seconds: 3600,
      outbound_travel_seconds: 1080,
      effective_hourly_rate_pence: 1420,
      confidence: "HIGH",
      reason: "Effective hourly rate and travel cost are within the configured thresholds.",
    }),
  };
};

const analysis = await profitability.fetchJobProfitability({
  jobPricePence: 2000,
  taskDurationMinutes: 60,
  jobLocation: { latitude: 53.6, longitude: -1.2 },
  startsAt: "2026-06-20T17:00:00Z",
  workerLocation: { latitude: 53.5, longitude: -1.1 },
  mode: "bus",
});

assert.equal(analysis.status, "available");
assert.equal(profitability.formatSecondsAsMinutes(0), "0 min");
assert.equal(profitability.formatSecondsAsMinutes(-1), "Unavailable");
for (const invalid of [{job_price_pence: 1500}, {task_duration_seconds: 60}, {travel_cost_pence: null}, {net_earnings_pence: 2000}]) {
  sandbox.fetch = async () => ({ ok: true, json: async () => ({ ...analysis, ...invalid }) });
  await assert.rejects(profitability.fetchJobProfitability({
    jobPricePence: 2000, taskDurationMinutes: 60, jobLocation: {}, workerLocation: {}, mode: "walk",
  }), /couldn't check/);
}
assert.equal(capturedRequest.url, "http://localhost:8000/v1/jobs/profitability/analyze");
const body = JSON.parse(capturedRequest.options.body);
assert.deepEqual(body.job.location, { lat: 53.6, lon: -1.2 });
assert.deepEqual(body.worker.current_location, { lat: 53.5, lon: -1.1 });
assert.equal(body.job.price_pence, 2000);
assert.equal(body.job.task_duration_minutes, 60);
assert.equal(body.travel.mode, "bus");
assert.equal(body.travel.return_journey, false);

sandbox.fetch = async () => ({
  ok: false,
  status: 503,
  json: async () => ({}),
});
await assert.rejects(
  () =>
    profitability.fetchJobProfitability({
      jobPricePence: 2000,
      taskDurationMinutes: 60,
      jobLocation: { latitude: 53.6, longitude: -1.2 },
      startsAt: "2026-06-20T17:00:00Z",
      workerLocation: { latitude: 53.5, longitude: -1.1 },
      mode: "bus",
    }),
  /status 503/
);

console.log("profitability tests passed");
