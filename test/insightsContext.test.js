import test from "node:test";
import assert from "node:assert/strict";
import { buildInsightsContext } from "../src/insightsContext.js";

const cache = {
  updatedAt: null,
  months: {
    "2026-07": {
      budget: {
        envelopes: [
          {
            name: "Groceries",
            balancedAmount: -1000,
            actuals: [{ isIncome: false, billingAmount: 1600 }],
          },
        ],
      },
      transactions: [
        {
          transactionId: "t1",
          transactionDate: "2026-07-01",
          businessName: "Salary",
          amount: 10000,
          isIncome: true,
          sourceType: "checkingAccount",
        },
        {
          transactionId: "t2",
          transactionDate: "2026-07-02",
          businessName: "Shufersal",
          amount: 600,
          isIncome: false,
          sourceType: "creditCard",
          categoryLabel: "Food",
        },
        {
          // Checking-account credit-card payment: dropped from cashflow.
          transactionId: "t3",
          transactionDate: "2026-07-05",
          businessName: "כאל",
          amount: 1200,
          isIncome: false,
          sourceType: "checkingAccount",
          categoryLabel: "אחר",
        },
        {
          // User-excluded merchant below: dropped from cashflow.
          transactionId: "t4",
          transactionDate: "2026-07-10",
          businessName: "Wolt",
          amount: 400,
          isIncome: false,
          sourceType: "creditCard",
          categoryLabel: "Food",
        },
        {
          transactionId: "t5",
          transactionDate: "2026-07-12",
          businessName: "Rent",
          amount: 3000,
          isIncome: false,
          sourceType: "checkingAccount",
          categoryLabel: "Housing",
        },
      ],
    },
    "2026-06": {
      budget: { envelopes: [] },
      transactions: [
        {
          transactionId: "t6",
          transactionDate: "2026-06-15",
          businessName: "Shufersal",
          amount: 500,
          isIncome: false,
          sourceType: "creditCard",
          categoryLabel: "Food",
        },
      ],
    },
    "2026-05": {
      budget: {
        envelopes: [
          {
            name: "OutOfRange",
            balancedAmount: -100,
            actuals: [{ isIncome: false, billingAmount: 500 }],
          },
        ],
      },
      transactions: [
        {
          transactionId: "t7",
          transactionDate: "2026-05-20",
          businessName: "OldMerchant",
          amount: 9999,
          isIncome: false,
          sourceType: "creditCard",
          categoryLabel: "Food",
        },
      ],
    },
  },
};

const exclusions = { merchants: ["Wolt"] };
const range = { start: "2026-06-01", end: "2026-07-31", label: "summer" };

test("buildInsightsContext honors exclusions, credit-card removal, and range scoping", () => {
  const context = buildInsightsContext(cache, exclusions, range);

  // Totals: t2 (600) + t5 (3000) + t6 (500) = 4100 expenses; t1 income 10000.
  // t3 (credit-card payment), t4 (excluded merchant), t7 (out of range) all drop.
  assert.equal(context.summary.totalExpenses, 4100);
  assert.equal(context.summary.totalIncome, 10000);
  assert.equal(context.summary.netCashflow, 5900);
  assert.equal(context.summary.transactionCount, 4);
  assert.equal(context.currency, "ILS");
  assert.deepEqual(context.range, { start: "2026-06-01", end: "2026-07-31", label: "summer" });
});

test("buildInsightsContext exposes topCategory/topMerchant as {name,total,count}", () => {
  const context = buildInsightsContext(cache, exclusions, range);

  assert.deepEqual(context.summary.topCategory, { name: "Housing", total: 3000, count: 1 });
  assert.deepEqual(context.summary.topMerchant, { name: "Rent", total: 3000, count: 1 });

  const food = context.categories.find((item) => item.name === "Food");
  assert.deepEqual(food, { name: "Food", total: 1100, count: 2 });
  assert.equal(context.merchants.some((item) => item.name === "כאל"), false);
  assert.equal(context.merchants.some((item) => item.name === "Wolt"), false);
});

test("buildInsightsContext monthly totals reconcile with the summary", () => {
  const context = buildInsightsContext(cache, exclusions, range);

  assert.deepEqual(
    context.monthly.map((month) => month.month),
    ["2026-06", "2026-07"],
  );
  const totalMonthlyExpenses = context.monthly.reduce((sum, month) => sum + month.expenses, 0);
  const totalMonthlyIncome = context.monthly.reduce((sum, month) => sum + month.income, 0);
  assert.equal(totalMonthlyExpenses, context.summary.totalExpenses);
  assert.equal(totalMonthlyIncome, context.summary.totalIncome);
});

test("buildInsightsContext scopes envelopesOverBudget to the range months", () => {
  const context = buildInsightsContext(cache, exclusions, range);

  assert.deepEqual(context.envelopesOverBudget, [
    { name: "Groceries", planned: 1000, actual: 1600, overBy: 600, month: "2026-07" },
  ]);
});

test("buildInsightsContext never leaks raw transaction rows", () => {
  const context = buildInsightsContext(cache, exclusions, range);

  assert.equal("transactions" in context, false);
  assert.deepEqual(Object.keys(context).sort(), [
    "categories",
    "currency",
    "envelopesOverBudget",
    "merchants",
    "monthly",
    "range",
    "summary",
  ]);
});

test("buildInsightsContext defaults exclusions and tolerates an empty cache", () => {
  const context = buildInsightsContext({ months: {} }, undefined, range);
  assert.equal(context.summary.totalExpenses, 0);
  assert.equal(context.summary.totalIncome, 0);
  assert.equal(context.summary.topCategory, null);
  assert.equal(context.summary.topMerchant, null);
  assert.deepEqual(context.categories, []);
  assert.deepEqual(context.envelopesOverBudget, []);
});
