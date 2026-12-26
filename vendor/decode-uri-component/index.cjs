// query-string 7 expects a callable CommonJS export. Upstream 0.5.1 is ESM.
// Delegate all decoding to the unmodified, patched upstream implementation.
module.exports = require("decode-uri-component-patched").default;
