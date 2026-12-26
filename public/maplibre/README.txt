MapLibre GL JS 6.4.1 same-origin module-worker assets.
Copied unchanged from the installed maplibre-gl/dist package, with its licence.
The Expo 54 web map sets this worker URL because Metro emits classic JS bundles.
When changing maplibre-gl, update both .mjs files together from that exact version.
scripts/test-map-privacy.mjs verifies their bytes against the installed package.
