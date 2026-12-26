import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";

function loadTsModule(path, overrides = {}, globals = {}) {
  const sourcePath = resolve(path);
  const source = readFileSync(sourcePath, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText;
  const sandbox = {
    ...globals,
    exports: {},
    module: { exports: {} },
    require: (name) => {
      if (overrides[name]) return overrides[name];
      throw new Error(`Unexpected require: ${name}`);
    },
  };
  sandbox.module.exports = sandbox.exports;
  vm.runInNewContext(compiled, sandbox, { filename: sourcePath });
  return sandbox;
}

const postcodeDistrictsSandbox = loadTsModule("lib/postcodeDistricts.ts");
const reverseRequests = [];
let reverseResponse = { ok: true, json: async () => ({ result: [{ postcode: "DN11 8AA", outcode: "DN11" }] }) };
let allowBrowserLocation = true;
const point = { latitude: 53.471234, longitude: -1.104321 };
const geocoding = loadTsModule("lib/geocoding.ts", { "./postcodeDistricts": postcodeDistrictsSandbox.module.exports }, {
  AbortController, setTimeout, clearTimeout,
  navigator: { geolocation: { getCurrentPosition(success, error, options) {
    assert.equal(options.enableHighAccuracy, false);
    if (allowBrowserLocation) success({ coords: point });
    else error({ code: 1 });
  } } },
  fetch: async (url) => {
    reverseRequests.push(new URL(url));
    return reverseResponse;
  },
}).module.exports;
const browserPoint = await geocoding.getCurrentGpsPoint();
assert.equal(browserPoint.latitude, point.latitude);
assert.equal(browserPoint.longitude, point.longitude);
allowBrowserLocation = false;
assert.equal(await geocoding.getCurrentGpsPoint(), null);
assert.equal(reverseRequests.length, 0);
assert.equal(await geocoding.reverseGeocodePostcodeArea(point), "DN11");
assert.equal(reverseRequests[0].origin, "https://api.postcodes.io");
assert.equal(reverseRequests[0].searchParams.get("lat"), "53.471");
assert.equal(reverseRequests[0].searchParams.get("lon"), "-1.104");
assert.equal(reverseRequests[0].searchParams.get("limit"), "1");
assert.equal(await geocoding.reverseGeocodePostcodeArea({ ...point, latitude: NaN }), null);
assert.equal(reverseRequests.length, 1);
reverseResponse = { ok: true, json: async () => ({ result: [{ outcode: "DN11 8AA" }] }) };
assert.equal(await geocoding.reverseGeocodePostcodeArea(point), null);
reverseResponse = { ok: true, json: async () => ({ result: null }) };
assert.equal(await geocoding.reverseGeocodePostcodeArea(point), null);
reverseResponse = { ok: false };
assert.equal(await geocoding.reverseGeocodePostcodeArea(point), null);

const geocodeCalls = [];
const mapPrivacySandbox = loadTsModule("lib/mapPrivacy.ts", {
  "./postcodeDistricts": postcodeDistrictsSandbox.module.exports,
  "./geocoding": {
    geocodePostcodeArea: async (postcode) => {
      geocodeCalls.push(postcode);
      return postcode === "DN11" ? { latitude: 53.43, longitude: -1.08 } : null;
    },
  },
});
const mapPrivacy = mapPrivacySandbox.module.exports;

const exactJob = {
  id: "job-private-location",
  postcode: "DN11 8AA",
  postcode_district: "DN11",
  lat: 53.471234,
  lng: -1.104321,
};

assert.equal(mapPrivacy.canUseExactJobCoordinates("public_browse"), false);
assert.equal(mapPrivacy.canUseExactJobCoordinates("poster_private"), true);
assert.equal(mapPrivacy.canUseExactJobCoordinates("accepted_worker_private"), true);

const sanitized = mapPrivacy.sanitizeJobForPublicBrowse(exactJob);
assert.equal(sanitized.lat, null);
assert.equal(sanitized.lng, null);
assert.equal(exactJob.lat, 53.471234);
assert.equal(exactJob.lng, -1.104321);

const publicPoint = await mapPrivacy.resolveJobRoutePoint(exactJob, "public_browse");
assert.equal(publicPoint.precision, "approximate");
assert.equal(publicPoint.point.latitude, 53.43);
assert.equal(publicPoint.point.longitude, -1.08);
assert.deepEqual(geocodeCalls, ["DN11"]);

const posterPoint = await mapPrivacy.resolveJobRoutePoint(exactJob, "poster_private");
assert.equal(posterPoint.precision, "exact");
assert.equal(posterPoint.point.latitude, 53.471234);
assert.equal(posterPoint.point.longitude, -1.104321);

geocodeCalls.length = 0;
const browsePoints = await mapPrivacy.preparePublicBrowseJobPoints([exactJob]);
assert.equal(browsePoints.length, 1);
assert.equal(browsePoints[0].area, "DN11");
assert.equal(browsePoints[0].point.latitude, 53.43);
assert.equal(browsePoints[0].point.longitude, -1.08);
assert.notEqual(browsePoints[0].point.latitude, exactJob.lat);
assert.notEqual(browsePoints[0].point.longitude, exactJob.lng);
assert.deepEqual(geocodeCalls, ["DN11"]);

console.log("map privacy tests passed");

// Expo's classic web chunks must parse ESM libraries without leaving import.meta syntax.
const { createRequire } = await import("node:module");
const require = createRequire(import.meta.url);
const babel = require("@babel/core");
const compiledMeta = babel.transformSync("const location = import.meta.url;", {
  filename: resolve("web-map-compatibility.js"),
  caller: { name: "metro", platform: "web", supportsStaticESM: false },
}).code;
assert.doesNotMatch(compiledMeta, /import\.meta/);
for (const name of ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"]) {
  assert.equal(readFileSync(`public/maplibre/${name}`, "utf8"), readFileSync(`node_modules/maplibre-gl/dist/${name}`, "utf8"));
}
assert.match(readFileSync("components/jobs/StreetBrowseMap.web.tsx", "utf8"), /setWorkerUrl\(new URL\("\/maplibre\/maplibre-gl-worker\.mjs"/);
