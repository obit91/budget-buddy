import test from "node:test";
import assert from "node:assert/strict";
import { buildDashboard } from "../src/insights.js";

test("insights avoid unsupported repetition, flexibility, and envelope claims", () => {
  const dashboard = buildDashboard({
    updatedAt: null,
    months: {
      "2026-05": {
        budget: {
          envelopes: [
            {
              name: "Groceries",
              balancedAmount: -100,
              actuals: [{ isIncome: false, billingAmount: 130 }],
            },
          ],
        },
        transactions: [
          {
            transactionDate: "2026-05-10",
            businessName: "Merchant One",
            amount: 200,
            isIncome: false,
            categoryLabel: "Dining",
            actualType: "variable",
          },
        ],
      },
      "2026-04": {
        budget: { envelopes: [] },
        transactions: [
          {
            transactionDate: "2026-04-10",
            businessName: "Merchant Two",
            amount: 120,
            isIncome: false,
            categoryLabel: "Dining",
            actualType: "fixed",
          },
        ],
      },
    },
  });

  const merchantInsight = dashboard.insights.find((insight) => insight.type === "merchant");
  assert.ok(merchantInsight);
  assert.doesNotMatch(merchantInsight.body, /repeats often/i);

  const envelopeInsight = dashboard.insights.find((insight) => insight.type === "saving");
  assert.equal(envelopeInsight.title, "Groceries exceeded plan");

  const mixInsight = dashboard.insights.find((insight) => insight.type === "mix");
  assert.match(mixInsight.title, /variable/i);
  assert.doesNotMatch(mixInsight.body, /flexible/i);
});

test("trend insight excludes the incomplete current month", () => {
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const previousMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const previousMonth = `${previousMonthDate.getFullYear()}-${String(previousMonthDate.getMonth() + 1).padStart(2, "0")}`;

  const dashboard = buildDashboard({
    updatedAt: null,
    months: {
      [currentMonth]: {
        budget: { envelopes: [] },
        transactions: [
          {
            transactionDate: `${currentMonth}-01`,
            businessName: "Current Partial",
            amount: 999,
            isIncome: false,
            categoryLabel: "Other",
          },
        ],
      },
      [previousMonth]: {
        budget: { envelopes: [] },
        transactions: [
          {
            transactionDate: `${previousMonth}-01`,
            businessName: "Completed",
            amount: 100,
            isIncome: false,
            categoryLabel: "Other",
          },
        ],
      },
    },
  });

  assert.equal(dashboard.insights.some((insight) => insight.type === "trend"), false);
});
