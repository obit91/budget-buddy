import test from "node:test";
import assert from "node:assert/strict";
import {
  applyTransactionFilters,
  formatDisplayDateRange,
  getPresetDateRange,
  getTransactionCategories,
  parseDisplayDateRange,
  sortTransactions,
} from "../public/transactionFilters.js";

const transactions = [
  {
    transactionDate: "2026-06-30",
    cashflowDate: "2026-06",
    businessName: "Salary",
    categoryLabel: "Income",
    amount: 10000,
    isIncome: true,
    actualType: "fixed",
  },
  {
    transactionDate: "2026-06-12",
    cashflowDate: "2026-06",
    businessName: "Grocery",
    categoryLabel: "Food",
    amount: 240,
    isIncome: false,
    actualType: "variable",
  },
  {
    transactionDate: "2026-05-01",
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

test("transaction range presets filter by transaction date", () => {
  const filtered = applyTransactionFilters(transactions, {
    dateMode: "range",
    rangePreset: "1m",
    today: new Date(2026, 5, 30),
  });

  assert.deepEqual(
    filtered.map((transaction) => transaction.businessName),
    ["Salary", "Grocery"],
  );
});

test("custom display date ranges use dd.mm.yyyy to dd.mm.yyyy", () => {
  assert.deepEqual(parseDisplayDateRange("01.05.2026 to 12.06.2026"), {
    start: "2026-05-01",
    end: "2026-06-12",
  });
  assert.equal(formatDisplayDateRange({ start: "2026-05-01", end: "2026-06-12" }), "01.05.2026 to 12.06.2026");
  assert.equal(parseDisplayDateRange("2026-05-01 to 2026-06-12"), null);
});

test("three month range preset starts three months back", () => {
  assert.deepEqual(getPresetDateRange("3m", new Date(2026, 6, 18)), {
    start: "2026-04-18",
    end: "2026-07-18",
  });
});

test("transactions sort by every displayed table column", () => {
  assert.deepEqual(sortTransactions(transactions, { key: "date", direction: "asc" }).map((t) => t.businessName), [
    "Rent",
    "Grocery",
    "Salary",
  ]);
  assert.deepEqual(sortTransactions(transactions, { key: "merchant", direction: "asc" }).map((t) => t.businessName), [
    "Grocery",
    "Rent",
    "Salary",
  ]);
  assert.deepEqual(sortTransactions(transactions, { key: "category", direction: "asc" }).map((t) => t.categoryLabel), [
    "Food",
    "Housing",
    "Income",
  ]);
  assert.deepEqual(sortTransactions(transactions, { key: "type", direction: "asc" }).map((t) => t.businessName), [
    "Salary",
    "Rent",
    "Grocery",
  ]);
  assert.deepEqual(sortTransactions(transactions, { key: "amount", direction: "desc" }).map((t) => t.businessName), [
    "Salary",
    "Rent",
    "Grocery",
  ]);
});
