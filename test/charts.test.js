import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCumulativeSeries,
  buildSavingsRateSeries,
  buildCategoryTimeSeries,
  countCompletedMonths,
} from "../public/charts.js";

const monthly = [
  { month: "2026-03", income: 10000, expenses: 6000, transactionCount: 20 },
  { month: "2026-04", income: 12000, expenses: 15000, transactionCount: 25 },
  { month: "2026-05", income: 0, expenses: 4000, transactionCount: 10 },
  { month: "2026-06", income: 9000, expenses: 3000, transactionCount: 18 },
];

test("buildCumulativeSeries returns a running sum of net cash flow oldest→newest", () => {
  const series = buildCumulativeSeries(monthly);

  assert.deepEqual(
    series.map((point) => point.month),
    ["2026-03", "2026-04", "2026-05", "2026-06"],
  );
  assert.deepEqual(
    series.map((point) => point.net),
    [4000, -3000, -4000, 6000],
  );
  assert.deepEqual(
    series.map((point) => point.cumulative),
    [4000, 1000, -3000, 3000],
  );
});

test("buildCumulativeSeries sorts unordered input and ignores malformed entries", () => {
  const series = buildCumulativeSeries([
    { month: "2026-04", income: 12000, expenses: 15000 },
    { month: "bad", income: 5, expenses: 1 },
    null,
    { month: "2026-03", income: 10000, expenses: 6000 },
  ]);

  assert.deepEqual(
    series.map((point) => point.month),
    ["2026-03", "2026-04"],
  );
  assert.equal(series.at(-1).cumulative, 1000);
});

test("buildCumulativeSeries returns [] for non-array input", () => {
  assert.deepEqual(buildCumulativeSeries(undefined), []);
  assert.deepEqual(buildCumulativeSeries(null), []);
});

test("buildSavingsRateSeries computes (income-expenses)/income as a fraction", () => {
  const series = buildSavingsRateSeries(monthly);

  assert.equal(series[0].rate, 0.4); // (10000-6000)/10000
  assert.equal(series[1].rate, -0.25); // (12000-15000)/12000
  assert.equal(series[3].rate, 6000 / 9000);
});

test("buildSavingsRateSeries guards divide-by-zero with a null rate", () => {
  const series = buildSavingsRateSeries(monthly);
  const zeroIncomeMonth = series.find((point) => point.month === "2026-05");

  assert.equal(zeroIncomeMonth.income, 0);
  assert.equal(zeroIncomeMonth.rate, null);
  assert.equal(zeroIncomeMonth.net, -4000);
});

test("buildCategoryTimeSeries picks top categories and aligns values to the month axis", () => {
  const transactions = [
    { cashflowDate: "2026-03", categoryLabel: "Dining", amount: 300, isIncome: false },
    { cashflowDate: "2026-03", categoryLabel: "Groceries", amount: 800, isIncome: false },
    { cashflowDate: "2026-04", categoryLabel: "Dining", amount: 500, isIncome: false },
    { cashflowDate: "2026-04", categoryLabel: "Groceries", amount: 200, isIncome: false },
    { cashflowDate: "2026-04", categoryLabel: "Transport", amount: 150, isIncome: false },
  ];

  const result = buildCategoryTimeSeries(transactions, {
    months: ["2026-03", "2026-04"],
    topN: 2,
  });

  assert.deepEqual(result.months, ["2026-03", "2026-04"]);
  assert.deepEqual(
    result.categories.map((category) => category.name),
    ["Groceries", "Dining"],
  );
  const groceries = result.categories.find((category) => category.name === "Groceries");
  assert.deepEqual(groceries.values, [800, 200]);
  assert.equal(groceries.total, 1000);
});

test("buildCategoryTimeSeries excludes income and user-excluded transactions", () => {
  const transactions = [
    { cashflowDate: "2026-03", categoryLabel: "Salary", amount: 9000, isIncome: true },
    { cashflowDate: "2026-03", categoryLabel: "Rent", amount: 4000, isIncome: false, excluded: true },
    { cashflowDate: "2026-03", categoryLabel: "Dining", amount: 250, isIncome: false },
  ];

  const result = buildCategoryTimeSeries(transactions, { months: ["2026-03"] });

  assert.deepEqual(
    result.categories.map((category) => category.name),
    ["Dining"],
  );
  assert.equal(result.categories[0].total, 250);
});

test("buildCategoryTimeSeries derives months from data when none are supplied", () => {
  const transactions = [
    { cashflowDate: "2026-05", categoryLabel: "Dining", amount: 100, isIncome: false },
    { cashflowDate: "2026-03", categoryLabel: "Dining", amount: 400, isIncome: false },
  ];

  const result = buildCategoryTimeSeries(transactions);

  assert.deepEqual(result.months, ["2026-03", "2026-05"]);
  assert.deepEqual(result.categories[0].values, [400, 100]);
});

test("buildCategoryTimeSeries uses absolute amounts and tolerates empty input", () => {
  const negative = buildCategoryTimeSeries([
    { cashflowDate: "2026-03", categoryLabel: "Dining", amount: -150, isIncome: false },
  ]);
  assert.equal(negative.categories[0].total, 150);

  assert.deepEqual(buildCategoryTimeSeries([]).categories, []);
  assert.deepEqual(buildCategoryTimeSeries(undefined).months, []);
});

test("countCompletedMonths excludes the possibly-partial current month", () => {
  assert.equal(countCompletedMonths(monthly, "2026-06"), 3);
  assert.equal(countCompletedMonths(monthly, "2026-07"), 4);
  assert.equal(countCompletedMonths([], "2026-06"), 0);
});
