# Sprint 1.6 Map Provider Planning And Privacy Checks

> Historical planning reference. Superseded for release decisions by the current implementation and release checks. OpenFreeMap is now the selected no-key provider in the reviewed local/staging source, using MapLibre with visible OpenStreetMap/OpenMapTiles/provider attribution and a schematic fallback. Public pins use approximate postcode areas; exact job locations use the protected assignment flow. The older live beta has not received this candidate. The comparison and coordinate-contract notes below describe an earlier design stage and must not be read as the current database schema or provider configuration. JavaScript exports are not signed native acceptance, and current release blockers must be resolved before deployment.

Status: privacy gate implemented for public browse. No map packages, API keys, or production data changes have been added.

## Current Coordinate Contract

- `public.jobs.lat` and `public.jobs.lng` are optional exact coordinates in the Supabase contract.
- `lib/types.ts` models `Job.lat` and `Job.lng` as optional nullable numbers.
- `lib/jobs.ts` does not select `lat,lng` for public browse payloads. It still selects `lat,lng` for private job detail payloads.
- `lib/mapPrivacy.ts` owns coordinate access decisions. Public browse uses `PUBLIC_BROWSE_COORDINATE_ACCESS`, strips exact coordinates defensively, and resolves selected-job route previews from postcode district only.
- `app/app/browse.tsx` no longer uses exact `lat/lng` for selected-job route previews. It keeps postcode district geocoding as the approximate fallback.
- `BrowseMapBase` displays the current SVG map using postcode district marker positions. It draws a polyline only when `route_ai_agent` returns real geometry.

Privacy status before a true street map: public/open browse no longer requests exact coordinates from Supabase and does not use exact coordinates for route preview. Keep this rule in place before enabling any real street-map provider.

## Recommended Privacy Rule

- Public browse and open-job discovery: show approximate area only. Use postcode district or another deliberately fuzzed point. Do not render exact customer coordinates and do not request exact route geometry to an open job.
- Poster private job detail: exact location is allowed for the poster's own job.
- Accepted worker job detail: exact location and Navigate action are allowed only after the worker is selected/accepted for that job.
- Non-accepted worker job detail: continue to show approximate area and provisional route estimates only.
- Route previews: exact origin/destination coordinates may be sent to `route-ai-agent` only when the current user is the poster or the accepted worker. Otherwise use approximate area or return "Route preview unavailable".
- Tests: `scripts/test-map-privacy.mjs` proves public browse ignores exact `jobs.lat/lng` and resolves an approximate postcode-district point.

## Provider Comparison

| Option | Fit | Web support | Native support | Keys/costs | Dev build | Notes |
|---|---|---:|---:|---|---:|---|
| Current SVG map | Safe immediate fallback | Yes | Yes | None | No | Privacy-safe if fed approximate points. Not a true street basemap. |
| MapLibre web-first | Best next web step | Yes | Possible later via MapLibre React Native | Library is open source; production tiles/style usually need MapTiler, Stadia, Mapbox-compatible, self-hosted, or similar costs/keys | Web no; native yes | MapLibre GL JS renders WebGL vector-tile maps from a style URL. Native MapLibre requires a config plugin and rebuild. |
| `react-native-maps` native-first | Strong native map option | No first-class web map | Yes | Android/Google Maps deployment needs Google Cloud setup/key; iOS can use Apple Maps | Usually no for Expo Go testing, but app-store deployment needs platform config | Would require a separate web implementation or fallback for Expo web. |
| Expo Maps | Watchlist, not recommended yet | No | Android/iOS only | Android needs Google Cloud Maps key; iOS uses Apple Maps | Yes | Expo documents it as alpha and not available in Expo Go. |

Provider docs reviewed:

- Expo Maps: https://docs.expo.dev/versions/latest/sdk/maps/
- Expo `react-native-maps`: https://docs.expo.dev/versions/latest/sdk/map-view/
- MapLibre GL JS: https://maplibre.org/maplibre-gl-js/docs/
- MapLibre React Native Expo setup: https://maplibre.org/maplibre-react-native/docs/setup/expo/

## Recommendation

Use a MapLibre web-first path behind a feature flag, while keeping the current SVG map as the native and no-key fallback.

Reasoning:

- FEN's current premium map work is already web/export oriented and must not break Expo web.
- MapLibre GL JS can give the desired street-map feel on web without committing the native app to a custom build immediately.
- MapLibre keeps provider choice flexible: MapTiler/Stadia/Mapbox-compatible styles, self-hosted tiles, or a later MapLibre Native setup.
- Native can stay on the SVG map until the exact-location privacy gate and custom dev build decision are complete.

Do not move to a native-first provider until exact-location authorization is enforced in data fetching and route-preview calls.

## Files Likely To Change For Implementation

- `components/jobs/BrowseMapBase.tsx`: keep shared fallback and bottom-sheet presentation.
- `components/jobs/BrowseMap.web.tsx`: switch to provider-based web implementation behind a feature flag.
- `components/jobs/BrowseMap.native.tsx`: keep prop forwarding and fallback until native provider is approved.
- `components/jobs/StreetBrowseMap.web.tsx`: likely new MapLibre web component.
- `app/app/browse.tsx`: apply privacy gate before passing coordinates or fetching route previews.
- `app/app/job/[id].tsx`: allow exact destination only for poster/accepted worker detail.
- `lib/jobs.ts`: split public browse fields from private/detail fields if exact coordinates must be withheld from browse.
- `lib/routeQuotes.ts`: keep geometry parsing and preserve source metadata.
- `lib/mapPrivacy.ts`: likely new helper for authorization and approximate/exact coordinate decisions.
- `.env.example`: add placeholders only when a provider is approved.
- `app.config.js`: add native map plugin/key config only if native provider is approved.
- `package.json` and `package-lock.json`: change only after package approval.

## Required Environment Placeholders Later

These should be placeholders only, never private secrets:

- `EXPO_PUBLIC_MAP_PROVIDER=svg`
- `EXPO_PUBLIC_MAP_STYLE_URL=`
- `EXPO_PUBLIC_MAP_TILE_URL=`
- `EXPO_PUBLIC_MAP_ATTRIBUTION=`
- `EXPO_PUBLIC_MAP_API_KEY=` only if the chosen tile/style provider requires a public browser/mobile token.

Provider tokens embedded in Expo public config are client-visible. Restrict them by domain, bundle id/package, usage, and provider-side quotas.

## Custom Dev Build Impact

- Current SVG map: no custom dev build.
- MapLibre GL JS web-only: no custom dev build.
- MapLibre React Native: custom development build required; it cannot be used in Expo Go and requires the config plugin/rebuild path.
- Expo Maps: custom development build required and currently alpha.
- `react-native-maps`: supported by Expo tooling, but production Google Maps setup still needs platform configuration and keys; web still needs a separate implementation.

## Expected Cost And Key Requirements

- Current SVG map: no external cost.
- MapLibre library: no library cost, but production tiles/style hosting usually has usage-based cost or self-hosting cost.
- MapTiler/Stadia/Mapbox-compatible style providers: expect a public API key/token with quotas and billing controls.
- Google Maps via Expo Maps or `react-native-maps`: requires Google Cloud setup/key for Android deployment and billing controls.
- Apple Maps on iOS: no separate public key in the same way, but platform terms still apply.

## Route Geometry Safety

- Keep the current rule: no real `route_ai_agent` geometry means no polyline.
- Do not synthesize straight lines, bezier lines, or road-like paths.
- Show markers only with "Route preview unavailable" when geometry is absent or the route service fails.
- Label approximate postcode-district results as approximate.
- Before enabling exact route geometry on public browse, add an authorization gate so only posters and accepted workers can request exact-coordinate previews.
