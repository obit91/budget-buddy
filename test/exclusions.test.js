import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {
  applyExclusionChange,
  applyExclusionReset,
  createEmptyExclusions,
  getExclusionsFilePath,
  isTransactionExcluded,
  normalizeExclusions,
  readExclusions,
  validateExclusionResetRequest,
  writeExclusions,
} from "../src/exclusions.js";
import { buildDashboard } from "../src/insights.js";

test("isTransactionExcluded matches by id, category, and merchant rules", () => {
  const exclusions = {
    version: 1,
    transactions: ["txn-1"],
    categories: ["Dining"],
    merchants: ["Wolt"],
  };

  assert.equal(isTransactionExcluded({ id: "txn-1", categoryLabel: "Food", businessName: "Shop" }, exclusions), true);
  assert.equal(isTransactionExcluded({ id: "txn-9", categoryLabel: "Dining", businessName: "Shop" }, exclusions), true);
  assert.equal(isTransactionExcluded({ id: "txn-9", categoryLabel: "Food", businessName: "Wolt" }, exclusions), true);
  assert.equal(isTransactionExcluded({ id: "txn-9", categoryLabel: "Food", businessName: "Shop" }, exclusions), false);
});

test("isTransactionExcluded matches newly-synced transactions via dynamic rules", () => {
  const exclusions = normalizeExclusions({ merchants: ["Wolt"] });
  const newlySyncedWolt = { id: "brand-new-id", categoryLabel: "Dining", businessName: "Wolt" };

  assert.equal(isTransactionExcluded(newlySyncedWolt, exclusions), true);
});

test("isTransactionExcluded tolerates empty and malformed exclusion sets", () => {
  assert.equal(isTransactionExcluded({ id: "a" }, undefined), false);
  assert.equal(isTransactionExcluded({ id: "a" }, {}), false);
  assert.equal(isTransactionExcluded(null, { transactions: ["a"] }), false);
  assert.equal(isTransactionExcluded({ id: "a" }, createEmptyExclusions()), false);
});

test("applyExclusionChange toggles rules idempotently without duplicates", () => {
  let exclusions = createEmptyExclusions();

  exclusions = applyExclusionChange(exclusions, { type: "merchant", value: "Wolt", excluded: true });
  exclusions = applyExclusionChange(exclusions, { type: "merchant", value: "Wolt", excluded: true });
  assert.deepEqual(exclusions.merchants, ["Wolt"]);

  exclusions = applyExclusionChange(exclusions, { type: "category", value: "Dining", excluded: true });
  assert.deepEqual(exclusions.categories, ["Dining"]);

  exclusions = applyExclusionChange(exclusions, { type: "merchant", value: "Wolt", excluded: false });
  assert.deepEqual(exclusions.merchants, []);
  assert.deepEqual(exclusions.categories, ["Dining"]);
});

test("validateExclusionResetRequest accepts known scopes and rejects the rest", () => {
  assert.deepEqual(validateExclusionResetRequest({ scope: "all" }), { scope: "all" });
  assert.deepEqual(validateExclusionResetRequest({ scope: "  merchant  " }), { scope: "merchant" });
  assert.deepEqual(validateExclusionResetRequest({ scope: "category" }), { scope: "category" });
  assert.deepEqual(validateExclusionResetRequest({ scope: "transaction" }), { scope: "transaction" });

  assert.throws(() => validateExclusionResetRequest({ scope: "account" }), /Invalid exclusion reset scope/);
  assert.throws(() => validateExclusionResetRequest({ scope: "" }), /Invalid exclusion reset scope/);
  assert.throws(() => validateExclusionResetRequest({}), /Invalid exclusion reset scope/);
});

test("applyExclusionReset clears only the requested scope", () => {
  const seed = () =>
    normalizeExclusions({
      transactions: ["txn-1"],
      categories: ["Dining", "Food"],
      merchants: ["Wolt"],
    });

  assert.deepEqual(applyExclusionReset(seed(), { scope: "all" }), createEmptyExclusions());

  assert.deepEqual(applyExclusionReset(seed(), { scope: "merchant" }), {
    version: 1,
    transactions: ["txn-1"],
    categories: ["Dining", "Food"],
    merchants: [],
  });

  assert.deepEqual(applyExclusionReset(seed(), { scope: "category" }), {
    version: 1,
    transactions: ["txn-1"],
    categories: [],
    merchants: ["Wolt"],
  });

  assert.deepEqual(applyExclusionReset(seed(), { scope: "transaction" }), {
    version: 1,
    transactions: [],
    categories: ["Dining", "Food"],
    merchants: ["Wolt"],
  });
});

test("exclusions read/write round-trips atomically under BUDGET_BUDDY_CACHE_DIR", async (t) => {
  const originalCacheDir = process.env.BUDGET_BUDDY_CACHE_DIR;
  const tempDir = path.join(
    process.cwd(),
    `.tmp-exclusions-test-${process.pid}-${Math.random().toString(36).slice(2)}`,
  );
  process.env.BUDGET_BUDDY_CACHE_DIR = tempDir;

  t.after(async () => {
    if (originalCacheDir === undefined) {
      delete process.env.BUDGET_BUDDY_CACHE_DIR;
    } else {
      process.env.BUDGET_BUDDY_CACHE_DIR = originalCacheDir;
    }
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  assert.deepEqual(await readExclusions(), createEmptyExclusions());

  const saved = await writeExclusions({
    transactions: ["txn-1", "txn-1"],
    categories: ["Dining"],
    merchants: ["Wolt", "Cafe"],
  });

  assert.deepEqual(saved.transactions, ["txn-1"]);
  assert.equal(getExclusionsFilePath(), path.join(tempDir, "exclusions.json"));
  assert.equal(path.basename(getExclusionsFilePath()), "exclusions.json");

  const reloaded = await readExclusions();
  assert.deepEqual(reloaded, {
    version: 1,
    transactions: ["txn-1"],
    categories: ["Dining"],
    merchants: ["Wolt", "Cafe"],
  });

  const raw = await fs.readFile(getExclusionsFilePath(), "utf8");
  assert.match(raw, /\n$/);
});

function buildExclusionFixtureCache() {
  return {
    updatedAt: null,
    months: {
      "2026-06": {
        budget: { envelopes: [] },
        transactions: [
          { transactionId: "salary-06", transactionDate: "2026-06-01", businessName: "Salary", amount: 10000, isIncome: true, sourceType: "checkingAccount" },
          { transactionId: "wolt-06", transactionDate: "2026-06-05", businessName: "Wolt", amount: 300, isIncome: false, sourceType: "creditCard", categoryLabel: "Dining", actualType: "variable" },
          { transactionId: "grocery-06", transactionDate: "2026-06-10", businessName: "Grocery", amount: 200, isIncome: false, sourceType: "creditCard", categoryLabel: "Food", actualType: "variable" },
          { transactionId: "cal-06", transactionDate: "2026-06-15", businessName: "כאל", amount: 1200, isIncome: false, sourceType: "checkingAccount", categoryLabel: "אחר" },
        ],
      },
      "2026-05": {
        budget: { envelopes: [] },
        transactions: [
          { transactionId: "wolt-05", transactionDate: "2026-05-04", businessName: "Wolt", amount: 150, isIncome: false, sourceType: "creditCard", categoryLabel: "Dining", actualType: "variable" },
          { transactionId: "rent-05", transactionDate: "2026-05-01", businessName: "Rent", amount: 4000, isIncome: false, sourceType: "checkingAccount", categoryLabel: "Housing", actualType: "fixed" },
        ],
      },
    },
  };
}

test("buildDashboard defaults to no exclusions and keeps credit-card composition", () => {
  const dashboard = buildDashboard(buildExclusionFixtureCache());

  assert.equal(dashboard.summary.totalIncome, 10000);
  assert.equal(dashboard.summary.totalExpenses, 4650); // 300 + 200 + 150 + 4000, כאל removed
  assert.equal(dashboard.summary.netCashflow, 5350);
  assert.equal(dashboard.summary.transactionCount, 5);
  assert.deepEqual(dashboard.exclusions, createEmptyExclusions());
  assert.equal(dashboard.transactions.some((transaction) => transaction.businessName === "כאל"), false);
  assert.equal(dashboard.merchants.some((merchant) => merchant.name === "כאל"), false);
  assert.equal(dashboard.transactions.every((transaction) => transaction.excluded === false), true);
});

test("buildDashboard removes merchant-excluded impact from cashflow but keeps it visible", () => {
  const exclusions = normalizeExclusions({ merchants: ["Wolt"] });
  const dashboard = buildDashboard(buildExclusionFixtureCache(), exclusions);

  // Summary/monthly/insights exclude Wolt (300 + 150).
  assert.equal(dashboard.summary.totalExpenses, 4200);
  assert.equal(dashboard.summary.netCashflow, 5800);
  assert.equal(dashboard.summary.transactionCount, 3);
  assert.equal(dashboard.summary.topMerchant.name, "Rent");

  const juneMonthly = dashboard.monthly.find((month) => month.month === "2026-06");
  const mayMonthly = dashboard.monthly.find((month) => month.month === "2026-05");
  assert.equal(juneMonthly.expenses, 200); // only Grocery
  assert.equal(mayMonthly.expenses, 4000); // only Rent

  // Still present in the Transactions tab, flagged.
  const woltTransactions = dashboard.transactions.filter((transaction) => transaction.businessName === "Wolt");
  assert.equal(woltTransactions.length, 2);
  assert.equal(woltTransactions.every((transaction) => transaction.excluded === true), true);
  assert.equal(woltTransactions.every((transaction) => transaction.excludedReason === "merchant"), true);

  // Still present in Breakdown rank lists, flagged; totals still include the amount.
  const woltMerchant = dashboard.merchants.find((merchant) => merchant.name === "Wolt");
  assert.equal(woltMerchant.excluded, true);
  assert.equal(woltMerchant.total, 450);

  const diningCategory = dashboard.categories.find((category) => category.name === "Dining");
  assert.equal(diningCategory.excluded, false); // excluded by merchant, not category
  assert.equal(diningCategory.total, 450);

  // Credit-card payment still removed entirely.
  assert.equal(dashboard.transactions.some((transaction) => transaction.businessName === "כאל"), false);

  // Echoes the active rule set for the frontend.
  assert.deepEqual(dashboard.exclusions.merchants, ["Wolt"]);
});

test("buildDashboard supports category and transaction-id exclusions with flags", () => {
  const categoryDashboard = buildDashboard(
    buildExclusionFixtureCache(),
    normalizeExclusions({ categories: ["Dining"] }),
  );
  assert.equal(categoryDashboard.summary.totalExpenses, 4200); // Dining (Wolt) removed
  const diningCategory = categoryDashboard.categories.find((category) => category.name === "Dining");
  assert.equal(diningCategory.excluded, true);
  assert.equal(
    categoryDashboard.transactions
      .filter((transaction) => transaction.categoryLabel === "Dining")
      .every((transaction) => transaction.excludedReason === "category"),
    true,
  );

  const idDashboard = buildDashboard(
    buildExclusionFixtureCache(),
    normalizeExclusions({ transactions: ["grocery-06"] }),
  );
  assert.equal(idDashboard.summary.totalExpenses, 4450); // Grocery (200) removed
  const grocery = idDashboard.transactions.find((transaction) => transaction.id === "grocery-06");
  assert.equal(grocery.excluded, true);
  assert.equal(grocery.excludedReason, "transaction");
});
