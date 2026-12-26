import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

function inputs(path) {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const fields = new Map();
  function visit(node) {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText(source) === "TextInput") {
      const attributes = new Map();
      for (const attribute of node.attributes.properties) {
        if (!ts.isJsxAttribute(attribute)) continue;
        const value = attribute.initializer;
        attributes.set(attribute.name.getText(source), value && ts.isStringLiteral(value) ? value.text : value?.getText(source));
      }
      fields.set(attributes.get("placeholder"), attributes);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return fields;
}

for (const [path, expected] of [
  ["app/auth/sign-up.tsx", { "Display name": "off", Email: "email", Postcode: "postal-code", Password: "new-password" }],
  ["app/auth/sign-in.tsx", { Email: "username", Password: "current-password", "Account email": "email" }],
]) {
  const fields = inputs(path);
  for (const [label, autoComplete] of Object.entries(expected)) {
    const field = fields.get(label);
    assert.ok(field, `${path}: missing ${label}`);
    assert.equal(field.get("autoComplete"), autoComplete, `${path}: ${label} autofill hint`);
    assert.equal(field.get("accessibilityLabel"), label, `${path}: ${label} accessible name`);
    assert.equal(field.get("autoCorrect"), "{false}", `${path}: ${label} must not be autocorrected`);
  }
  assert.ok(fields.get("Password").has("secureTextEntry"), `${path}: password masking`);
  assert.equal(fields.get("Password").get("autoCapitalize"), "none", `${path}: password must not be capitalized by a phone keyboard`);
}
console.log("Auth input autofill and accessible-name checks passed.");
