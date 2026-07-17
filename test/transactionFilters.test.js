import test from "node:test";
import assert from "node:assert/strict";
import {
  applyTransactionFilters,
  getTransactionCategories,
} from "../public/transactionFilters.js";

const transactions = [
  {
    cashflowDate: "2026-06",
    businessName: "Salary",
    categoryLabel: "Income",
    amount: 10000,
    isIncome: true,
    actualType: "fixed",
  },
  {
    cashflowDate: "2026-06",
    businessName: "Grocery",
    categoryLabel: "Food",
    amount: 240,
    isIncome: false,
    actualType: "variable",
  },
  {
    cashflowDate: "2026-05",
    businessName: "Rent",
    categoryLabel: "Housing",
    amount: 4000,
    isIncome: false,
    actualType: "fixed",
  },
];

test("transaction filters combine type, actual type, category, month, and amount bounds", () => {
  const filtered = applyTransactionFilters(transactions, {
    month: "2026-06",
    type: "expense",
    actualType: "variable",
    category: "Food",
    minAmount: "200",
    maxAmount: "300",
  });

  assert.deepEqual(
    filtered.map((transaction) => transaction.businessName),
    ["Grocery"],
  );
});

test("transaction filter search matches merchant and category text", () => {
  assert.equal(applyTransactionFilters(transactions, { query: "housing" }).length, 1);
  assert.equal(applyTransactionFilters(transactions, { query: "salary" }).length, 1);
});

test("transaction categories are unique and sorted", () => {
  assert.deepEqual(getTransactionCategories(transactions), ["Food", "Housing", "Income"]);
});
