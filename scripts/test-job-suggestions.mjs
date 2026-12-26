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

const draftPath = resolve("lib/jobDraft.ts");
const draftCompiled = ts.transpileModule(readFileSync(draftPath, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const draftExports = {};
vm.runInNewContext(draftCompiled, { exports: draftExports }, { filename: draftPath });
const { buildJobDraft, inferJobBudget } = draftExports;
const now = new Date(2026, 10, 30, 12);
const dog = buildJobDraft("Can someone walk my dog for half an hour tomorrow afternoon? I can pay ten pounds. I'm in dn11.", now);
assert.equal(dog.status, "ready");
assert.equal(dog.title, "Walk my dog for half an hour");
assert.equal(dog.category, "Dog Walking");
assert.equal(dog.budget, "10");
assert.equal(dog.locationPostcode, "DN11");
assert.equal(dog.preferredTime, "");
assert.match(dog.description, /tomorrow afternoon/);

const bins = buildJobDraft("Could someone take the bins down tomorrow at 2:30 pm in DN11 8AB? My budget is \u00a312.50.", now);
assert.equal(bins.title, "Take the bins down");
assert.equal(bins.category, "Shopping & Errands");
assert.equal(bins.budget, "12.5");
assert.equal(bins.locationPostcode, "DN11");
assert.equal(bins.preferredTime, "2026-12-01T14:30");
assert.doesNotMatch(bins.description, /8AB/);
assert.equal(buildJobDraft("Please look out for a parcel.").category, "Shopping & Errands");
assert.equal(buildJobDraft("Please collect a parcel from DN11 to S80.").locationPostcode, "");
assert.equal(buildJobDraft("Walk my dog today at 10 am", now).preferredTime, "");
assert.equal(buildJobDraft("Walk my dog tomorrow at 2 pm or 4 pm", now).preferredTime, "");
assert.equal(buildJobDraft("Walk my dog tomorrow at 8:90 pm", now).preferredTime, "");
assert.equal(buildJobDraft("Walk my dog. I can pay twenty-five pounds.").budget, "25");
for (const budget of ["", "I'll pay roughly 10 pounds", "I'll pay \u00a310-15", "I'll pay \u00a310 or \u00a315", "Can pay 10 pounds per hour", "I don't want to pay \u00a310", "I can pay \u00a32", "The groceries cost \u00a310"]) {
  assert.equal(buildJobDraft(`Please walk my dog. ${budget}`).budget, "", budget);
}
for (const privateDetail of ["at Flat 76", "at 12 Amber Road", "call 07700 900123", "email test@example.com"]) {
  assert.equal(buildJobDraft(`Please walk my dog ${privateDetail}`).status, "private-details", privateDetail);
}
assert.equal(buildJobDraft("  ? ").status, "empty");

assert.equal(inferJobBudget("I'll pay you 20."), "20");
assert.equal(inferJobBudget("I\u2019ll pay you 20 to take the bins down."), "20");
assert.equal(inferJobBudget("I can pay twenty."), "20");
assert.equal(inferJobBudget("My budget is 12.50."), "12.5");
assert.equal(inferJobBudget("I can pay 20 pounds."), "20");
const smallJob = "Take my bin out for a fiver";
assert.equal(buildJobDraft(smallJob).budget, "5");
assert.equal(buildJobDraft(smallJob).description, smallJob);
assert.equal(inferJobBudget("I'll pay you a FIVER."), "5");
assert.equal(inferJobBudget("Take bins out every day for a week. My budget is \u00a335 total."), "35");
assert.equal(inferJobBudget("Take my bin out every other day for \u00a335 total"), "35");
assert.equal(inferJobBudget("Take my bin out every other day. My total budget is \u00a335."), "35");
assert.equal(inferJobBudget("Take my bin out for \u00a35"), "5");
for (const amount of ["\u00a35", "five pounds", "a fiver"]) {
  assert.equal(buildJobDraft("Take my bin out every other day for " + amount).budget, "", amount);
  assert.equal(buildJobDraft("Take my bin out for " + amount + " every other day").budget, "", amount);
}
for (const description of [
  smallJob + " every other day",
  smallJob + " per visit",
  "Walk my dog for GBP5 weekly",
  "I can pay GBP10 per month",
  "I can pay GBP10/visit",
  "Every Monday take bins out for GBP5",
  "I can pay GBP5 to walk the dog every two days",
  "I can pay GBP5, every Friday",
  "I can pay GBP10 fortnightly",
  "I can pay GBP5 a time",
  "Take my bin out for \u00a35 every other day",
  "Take my bin out for \u00a35 per visit",
  "Take my bin out every other day for a fiver",
  "I won't pay a fiver",
  "I can pay a fiver or \u00a310",
  "My shopping cost a fiver",
]) {
  assert.equal(inferJobBudget(description), "", description);
}
for (const description of ["Walk my dog for 20 minutes", "I'll pay you 20 or 25", "I'll pay you 20 to thirty", "I'll pay you 20/hr", "I won't pay you 20", "I'll pay you 20 dollars", "I'll pay you 12.555", "I'll pay you 20. I can pay \u00a325 instead."]) {
  assert.equal(inferJobBudget(description), "", description);
}

console.log("job suggestion and draft tests passed");

const borrowing = buildJobDraft("Does someone have a vacuum I can borrow for one day? I can pay 10 pounds.");
assert.equal(borrowing.status, "ready");
assert.equal(borrowing.category, "Other", "a request to borrow a vacuum is not a cleaning labour request");
assert.equal(borrowing.budget, "10", "the offered amount is preserved without a platform fee");
assert.match(borrowing.description, /borrow for one day/);
console.log("Personal borrowing need preserves description, offered price and Other category.");
