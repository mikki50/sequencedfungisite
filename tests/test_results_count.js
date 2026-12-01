"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const source = html.match(/function updateResultsCount\(\) \{[\s\S]*?\n\}/);
assert.ok(source, "Result count renderer must exist");

const element = { hidden: true, textContent: "" };
const context = vm.createContext({
  document: { getElementById: () => element },
  searchHasBeenSubmitted: true,
  reviewMode: false,
  loading: false,
  catalogDataPartial: false,
  lastRenderedResultCount: 3,
  catalogMode: true,
  globalSequenceResults: false,
  observations: [{}],
  totalSearchResults: 3
});
vm.runInContext(source[0], context);
context.updateResultsCount();
assert.equal(element.textContent, "3 results");
assert.equal(element.hidden, false);

context.lastRenderedResultCount = 1;
context.updateResultsCount();
assert.equal(element.textContent, "1 result");

context.lastRenderedResultCount = 0;
context.updateResultsCount();
assert.equal(element.textContent, "0 results");

context.loading = true;
context.updateResultsCount();
assert.equal(element.hidden, true);
context.loading = false;
context.catalogDataPartial = true;
context.updateResultsCount();
assert.equal(element.hidden, true);

context.catalogDataPartial = false;
context.catalogMode = false;
context.lastRenderedResultCount = 1;
context.updateResultsCount();
assert.equal(element.textContent, "1 result loaded");

console.log("Result count tests passed.");
