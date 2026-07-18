// Pure, DOM-free helpers that reshape the dashboard payload into the series the
// Charts tab renders. Everything here honors cash-flow exclusions: it either
// consumes `monthly` (already excluded upstream) or filters `excluded` txns.
// Rendering (SVG/DOM) lives in app.js so these stay unit-testable.

const MONTH_PATTERN = /^\d{4}-\d{2}$/;

function toNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeMonthly(monthly) {
  if (!Array.isArray(monthly)) {
    return [];
  }

  return monthly
    .filter((entry) => entry && MONTH_PATTERN.test(String(entry.month)))
    .map((entry) => ({
      month: String(entry.month),
      income: toNumber(entry.income),
      expenses: toNumber(entry.expenses),
    }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Running sum of net cash flow (income − expenses) across months.
 * @returns {{month: string, net: number, cumulative: number}[]} oldest→newest
 */
export function buildCumulativeSeries(monthly) {
  let runningTotal = 0;

  return normalizeMonthly(monthly).map((entry) => {
    const net = entry.income - entry.expenses;
    runningTotal += net;
    return { month: entry.month, net, cumulative: runningTotal };
  });
}

/**
 * Per-month savings rate: (income − expenses) / income, as a fraction.
 * Divide-by-zero is guarded — a month with income 0 gets rate `null` so the
 * caller can skip/gap that point rather than draw a misleading value.
 * @returns {{month: string, income: number, expenses: number, net: number, rate: number|null}[]}
 */
export function buildSavingsRateSeries(monthly) {
  return normalizeMonthly(monthly).map((entry) => {
    const net = entry.income - entry.expenses;
    const rate = entry.income > 0 ? net / entry.income : null;
    return {
      month: entry.month,
      income: entry.income,
      expenses: entry.expenses,
      net,
      rate,
    };
  });
}

/**
 * Monthly spend for the top expense categories, aligned to a shared month axis.
 * Only non-excluded expense transactions contribute, keeping the series
 * consistent with Overview/Trends.
 *
 * @param {Array} transactions dashboard.transactions
 * @param {{months?: string[], topN?: number}} [options]
 *   months — canonical oldest→newest month list to align values to. When omitted
 *   it is derived from the transactions' cashflowDates.
 * @returns {{months: string[], categories: {name: string, total: number, values: number[]}[]}}
 */
export function buildCategoryTimeSeries(transactions, options = {}) {
  const { topN = 5 } = options;
  const expenses = (Array.isArray(transactions) ? transactions : []).filter(
    (transaction) =>
      transaction &&
      transaction.excluded !== true &&
      !transaction.isIncome &&
      MONTH_PATTERN.test(String(transaction.cashflowDate)),
  );

  const months = Array.isArray(options.months) && options.months.length
    ? [...options.months].filter((month) => MONTH_PATTERN.test(String(month))).sort((a, b) => a.localeCompare(b))
    : [...new Set(expenses.map((transaction) => String(transaction.cashflowDate)))].sort((a, b) =>
        a.localeCompare(b),
      );

  const monthIndex = new Map(months.map((month, index) => [month, index]));

  const totalsByCategory = new Map();
  for (const transaction of expenses) {
    const month = String(transaction.cashflowDate);
    if (!monthIndex.has(month)) {
      continue;
    }
    const name = transaction.categoryLabel || "Uncategorized";
    const amount = Math.abs(toNumber(transaction.amount));
    const bucket = totalsByCategory.get(name) || {
      name,
      total: 0,
      values: new Array(months.length).fill(0),
    };
    bucket.total += amount;
    bucket.values[monthIndex.get(month)] += amount;
    totalsByCategory.set(name, bucket);
  }

  const categories = [...totalsByCategory.values()]
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    .slice(0, Math.max(0, topN));

  return { months, categories };
}

/**
 * Number of months that are not the (possibly-partial) current month.
 * Used to decide whether there is enough history to draw trustworthy charts.
 */
export function countCompletedMonths(monthly, currentMonth) {
  return normalizeMonthly(monthly).filter((entry) => entry.month !== currentMonth).length;
}
