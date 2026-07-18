import test from "node:test";
import assert from "node:assert/strict";
import {
  countExclusions,
  countExclusionsForScope,
  describeExclusionResetScope,
  formatExclusionSummary,
  isExclusionResetScope,
  resetExclusionConfirmMessage,
  resetExclusionSuccessMessage,
  summarizeGroupExclusion,
} from "../public/exclusions.js";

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

const scopedExclusions = { transactions: ["a", "b"], categories: ["Food"], merchants: [] };

test("isExclusionResetScope recognizes only the supported scopes", () => {
  assert.equal(isExclusionResetScope("all"), true);
  assert.equal(isExclusionResetScope("transaction"), true);
  assert.equal(isExclusionResetScope("category"), true);
  assert.equal(isExclusionResetScope("merchant"), true);
  assert.equal(isExclusionResetScope("account"), false);
  assert.equal(isExclusionResetScope(""), false);
  assert.equal(isExclusionResetScope(undefined), false);
});

test("countExclusionsForScope counts per scope and totals for 'all'", () => {
  assert.equal(countExclusionsForScope(scopedExclusions, "all"), 3);
  assert.equal(countExclusionsForScope(scopedExclusions, "transaction"), 2);
  assert.equal(countExclusionsForScope(scopedExclusions, "category"), 1);
  assert.equal(countExclusionsForScope(scopedExclusions, "merchant"), 0);
  assert.equal(countExclusionsForScope(scopedExclusions, "unknown"), 0);
  assert.equal(countExclusionsForScope(undefined, "all"), 0);
  assert.equal(countExclusionsForScope(null, "category"), 0);
});

test("reset scope descriptions and messages read naturally", () => {
  assert.equal(describeExclusionResetScope("all"), "cash-flow exclusions");
  assert.equal(describeExclusionResetScope("merchant"), "excluded merchants");
  assert.equal(describeExclusionResetScope("category"), "excluded categories");
  assert.equal(describeExclusionResetScope("transaction"), "excluded transactions");
  assert.equal(describeExclusionResetScope("bogus"), "");

  assert.equal(
    resetExclusionConfirmMessage("merchant"),
    "Reset excluded merchants? This brings the affected items back into cash flow.",
  );
  assert.equal(resetExclusionSuccessMessage("all"), "Reset cash-flow exclusions.");
  assert.equal(resetExclusionConfirmMessage("bogus"), "");
  assert.equal(resetExclusionSuccessMessage("bogus"), "");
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

const groupTransactions = [
  { id: "salary", isIncome: true, categoryLabel: "Dining", businessName: "Wolt", excluded: true },
  { id: "wolt-1", isIncome: false, categoryLabel: "Dining", businessName: "Wolt", excluded: false },
  { id: "wolt-2", isIncome: false, categoryLabel: "Dining", businessName: "Wolt", excluded: true },
  { id: "cafe-1", isIncome: false, categoryLabel: "Dining", businessName: "Cafe", excluded: true },
  { id: "grocery-1", isIncome: false, categoryLabel: "Groceries", businessName: "Market", excluded: false },
  { id: "market-2", isIncome: false, categoryLabel: "Groceries", businessName: "Market", excluded: true },
];

test("summarizeGroupExclusion reports all-included groups", () => {
  assert.deepEqual(
    summarizeGroupExclusion([
      { isIncome: false, categoryLabel: "Travel", businessName: "Train", excluded: false },
    ], { type: "category", name: "Travel" }),
    { total: 1, excluded: 0 },
  );
});

test("summarizeGroupExclusion reports partially and fully excluded groups", () => {
  assert.deepEqual(
    summarizeGroupExclusion(groupTransactions, { type: "merchant", name: "Wolt" }),
    { total: 2, excluded: 1 },
  );

  assert.deepEqual(
    summarizeGroupExclusion([
      { isIncome: false, categoryLabel: "Dining", businessName: "Cafe", excluded: true },
      { isIncome: false, categoryLabel: "Dining", businessName: "Cafe", excluded: true },
    ], { type: "merchant", name: "Cafe" }),
    { total: 2, excluded: 2 },
  );
});

test("summarizeGroupExclusion ignores income and non-matching names", () => {
  assert.deepEqual(
    summarizeGroupExclusion(groupTransactions, { type: "category", name: "Dining" }),
    { total: 3, excluded: 2 },
  );

  assert.deepEqual(
    summarizeGroupExclusion(groupTransactions, { type: "merchant", name: "Missing" }),
    { total: 0, excluded: 0 },
  );
});

test("summarizeGroupExclusion tolerates empty and malformed input", () => {
  assert.deepEqual(summarizeGroupExclusion([], { type: "category", name: "Dining" }), { total: 0, excluded: 0 });
  assert.deepEqual(summarizeGroupExclusion(null, { type: "category", name: "Dining" }), { total: 0, excluded: 0 });
  assert.deepEqual(summarizeGroupExclusion("nope", { type: "merchant", name: "Wolt" }), { total: 0, excluded: 0 });
  assert.deepEqual(summarizeGroupExclusion(groupTransactions), { total: 0, excluded: 0 });
  assert.deepEqual(summarizeGroupExclusion(groupTransactions, null), { total: 0, excluded: 0 });
  assert.deepEqual(summarizeGroupExclusion(groupTransactions, { type: "unknown", name: "Wolt" }), { total: 0, excluded: 0 });
});
