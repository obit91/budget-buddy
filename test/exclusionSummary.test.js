import test from "node:test";
import assert from "node:assert/strict";
import { countExclusions, formatExclusionSummary } from "../public/exclusions.js";

test("countExclusions sums transaction, category, and merchant rules", () => {
  assert.equal(
    countExclusions({ transactions: ["a", "b"], categories: ["Food"], merchants: [] }),
    3,
  );
});

test("countExclusions tolerates missing or malformed input", () => {
  assert.equal(countExclusions(undefined), 0);
  assert.equal(countExclusions(null), 0);
  assert.equal(countExclusions({}), 0);
  assert.equal(countExclusions({ transactions: "nope", categories: null }), 0);
});

test("formatExclusionSummary uses singular and plural wording", () => {
  assert.equal(formatExclusionSummary(0), "");
  assert.equal(formatExclusionSummary(1), "1 item excluded from cash flow");
  assert.equal(formatExclusionSummary(4), "4 items excluded from cash flow");
});

test("formatExclusionSummary guards against invalid counts", () => {
  assert.equal(formatExclusionSummary(-2), "");
  assert.equal(formatExclusionSummary(Number.NaN), "");
  assert.equal(formatExclusionSummary(2.9), "2 items excluded from cash flow");
});
