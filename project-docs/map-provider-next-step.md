# Map Provider Next Step

Status: MapLibre GL JS is implemented for web behind a feature flag. Native still uses the SVG fallback.

## Current Placeholder Limitations

- Web can now use a real MapLibre street-map style when `EXPO_PUBLIC_MAP_PROVIDER=maplibre` and `EXPO_PUBLIC_MAP_STYLE_URL` are configured.
- Without those env vars, or if MapLibre/style loading fails, browse falls back to the SVG approximate area map.
- Native still uses the SVG approximate area map. No native map provider has been added.
- Public browse intentionally uses postcode district positioning only. It must not render exact customer `jobs.lat/lng`.
- A route polyline is drawn only when route-ai-agent returns real leg geometry. Missing geometry remains "Route preview unavailable."
- Navigate opens an external maps search for the approximate area, not an exact private address.

## Current Provider Boundary

- `maplibre-gl` is installed for web only.
- No browser/mobile map API key or tile/style URL is committed. Local/deploy env must provide provider configuration.
- Native map options may require platform configuration, billing setup, and possibly a custom development build.
- The privacy gate was implemented before the provider path so a street map cannot accidentally expose exact open-job locations.

## Current Implementation Path

Current implemented path: MapLibre web-first behind a feature flag, while keeping the current SVG map as the native/no-key fallback.

Current and possible future package path:

- Web: `maplibre-gl`
- Native later: `@maplibre/maplibre-react-native`, only after approving a custom dev build path
- Tiles/style: MapTiler, Stadia Maps, Mapbox-compatible style endpoint, or self-hosted OpenStreetMap-compatible vector tiles

Deployment environment fields:

- `EXPO_PUBLIC_MAP_PROVIDER=svg|maplibre`
- `EXPO_PUBLIC_MAP_STYLE_URL=`
- `EXPO_PUBLIC_MAP_ATTRIBUTION=`
- `EXPO_PUBLIC_MAP_API_KEY=` only if the selected tile/style provider requires a public token

Do not put private server-side keys in Expo public env vars. Any public token should be restricted by allowed web domains, usage quotas, and billing alerts.

## Web Vs Native Trade-Offs

- MapLibre GL JS gives the fastest route to a premium web street-map experience and does not require a custom native build for web.
- MapLibre React Native gives closer native parity later, but requires native setup and cannot be treated like an Expo Go-only change.
- `react-native-maps` is strong for native Google/Apple maps but does not solve Expo web cleanly.
- Expo Maps is worth watching, but it is not the best first step while web support and provider flexibility matter.

## Deployment Decisions Still Needed

Before enabling MapLibre in a deployment, decide:

- Tile/style provider and expected cost/usage limits.
- Public-token restrictions for web domains and native bundle/package IDs.
- Whether native maps should wait or move to a custom development build.
- Final privacy rule for exact route previews on poster and accepted-worker job detail screens.
