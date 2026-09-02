import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";

const sourcePath = resolve("lib/jobSuggestions.ts");
const compiled = ts.transpileModule(readFileSync(sourcePath, "utf8"), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText;
const sandbox = {
  exports: {},
  module: { exports: {} },
  require: (name) => {
    if (name === "./categories") {
      return {
        CATEGORY_OPTIONS: [
          "Moving / lifting",
          "Garden & Outdoor",
          "Delivery / collection",
          "Shopping & Errands",
          "Dog Walking",
          "Cleaning",
          "Decorating & Basic DIY",
          "Assembly",
          "Coding & Tech Help",
          "Business & Admin",
          "Companionship & Errands",
          "Other",
        ],
      };
    }
    throw new Error(`Unexpected require: ${name}`);
  },
};
sandbox.module.exports = sandbox.exports;
vm.runInNewContext(compiled, sandbox, { filename: sourcePath });
const suggestions = sandbox.module.exports;

const parsed = suggestions.parseJobSuggestion({
  description: "  Help move a sofa carefully.  ",
  budget: 35,
  category: "Moving / lifting",
});
assert.equal(parsed.description, "Help move a sofa carefully.");
assert.equal(parsed.budget, 35);
assert.equal(parsed.category, "Moving / lifting");

const requested = await suggestions.requestJobSuggestion(
  { title: "Help move a sofa", category: "Moving / lifting" },
  async (request) => {
    assert.equal(request.title, "Help move a sofa");
    assert.equal(request.category, "Moving / lifting");
    return { description: "Move one sofa.", budget: "40", category: "Moving / lifting" };
  }
);
assert.equal(requested.description, "Move one sofa.");
assert.equal(requested.budget, 40);

assert.equal(
  JSON.stringify(suggestions.applyJobSuggestion({ description: "", budget: "" }, requested)),
  JSON.stringify({ description: "Move one sofa.", budget: "40" })
);
assert.equal(
  JSON.stringify(suggestions.applyJobSuggestion(
    { description: "Keep my detailed wording.", budget: "55" },
    requested
  )),
  JSON.stringify({ description: "Keep my detailed wording.", budget: "55" })
);

for (const malformed of [
  null,
  {},
  { description: "Description only", budget: 0, category: "Other" },
  { description: "Description", budget: 20, category: "Unknown" },
]) {
  assert.throws(() => suggestions.parseJobSuggestion(malformed), /suggestion/i);
}

assert.equal(suggestions.isLatestSuggestionRequest(3, 3), true);
assert.equal(suggestions.isLatestSuggestionRequest(2, 3), false);

console.log("job suggestion tests passed");
