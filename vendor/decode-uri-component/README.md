# Decoder compatibility

Expo Router 6 uses query-string 7, which requires a callable CommonJS decoder.
The patched upstream decode-uri-component 0.5.1 is ESM-only. This adapter keeps
that calling convention while delegating to the pinned official upstream
package through the decode-uri-component-patched npm alias. It contains no
decoder implementation and must not be substituted for an older decoder.

Node 22.12 or newer is required for synchronous ESM interop in build tools.
Metro transforms the upstream ESM for app bundles. Dependency compatibility
checks and the real router/browser journey must pass when updating this pair.
