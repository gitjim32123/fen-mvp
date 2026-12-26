// Metro 0.83's asset builder passes either a local filename or an image Buffer.
// Upstream 2.x accepts Uint8Array; preserve its actual parser and support the older
// local-file calling convention. This is used only by the Node build dependency.
const { readFileSync } = require("node:fs");
const upstream = require("image-size-patched");
function imageSize(input) {
  return upstream.imageSize(typeof input === "string" ? readFileSync(input) : input);
}
module.exports = Object.assign(imageSize, upstream, { imageSize, default: imageSize });
