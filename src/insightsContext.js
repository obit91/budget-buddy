// Aggregates-only, range-scoped financial context for AI insights.
//
// This is the single data-egress surface Linus audits: it takes the raw cache +
// user exclusions and produces EXACTLY the `context` shape Livingston's
// buildInsightsPrompt consumes — no raw per-transaction rows ever leave here.
//
// Figures reuse the exact rules from src/insights.js so they match what's on the
// dashboard: credit-card-payment artifacts are dropped, user-excluded
// transactions are dropped, and only the remaining transactions whose date falls
// within [start, end] feed the totals.

import {
  createEmptyExclusions,
  isTransactionExcluded,
  normalizeExclusions,
} from "./exclusions.js";
import {
  collectEnvelopesOverBudget,
  excludeCreditCardPaymentTransactions,
  groupTotals,
  normalizeTransactions,
  sum,
} from "./insights.js";

const CURRENCY = "ILS";
const TOP_LIMIT = 12;

/**
 * Build the aggregates-only context for a resolved range.
 *
 * @param {{ months: object }} cache
 * @param {object} exclusions
 * @param {{ start: string, end: string, label?: string }} range
 * @returns {object} Livingston's context shape.
 */
export function buildInsightsContext(cache, exclusions = createEmptyExclusions(), range = {}) {
  const rules = normalizeExclusions(exclusions);
  const start = typeof range?.start === "string" ? range.start : null;
  const end = typeof range?.end === "string" ? range.end : null;
  const label =
    typeof range?.label === "string" && range.label.trim() !== ""
      ? range.label.trim()
      : start && end
        ? `${start} → ${end}`
        : "";

  const cachedMonths = cache && cache.months ? Object.keys(cache.months).sort() : [];
  const rawTransactions = cachedMonths.flatMap((month) =>
    normalizeTransactions(cache.months[month]?.transactions, month),
  );

  // Same composition as insights.js buildDashboard's includedTransactions, then
  // scoped to the requested date range.
  const included = excludeCreditCardPaymentTransactions(rawTransactions)
    .filter((transaction) => !isTransactionExcluded(transaction, rules))
    .filter((transaction) => isWithinRange(transaction.transactionDate, start, end));

  const expenses = included.filter((transaction) => !transaction.isIncome);
  const incomes = included.filter((transaction) => transaction.isIncome);

  const totalExpenses = sum(expenses.map((transaction) => transaction.amount));
  const totalIncome = sum(incomes.map((transaction) => transaction.amount));

  const categories = groupTotals(expenses, "categoryLabel").slice(0, TOP_LIMIT);
  const merchants = groupTotals(expenses, "businessName").slice(0, TOP_LIMIT);

  const monthly = buildMonthlyForRange(included);

  const rangeMonths = start && end ? monthsInRange(start, end) : cachedMonths;
  const envelopesOverBudget = collectEnvelopesOverBudget(rangeMonths, cache).map((item) => ({
    name: item.name,
    planned: item.planned,
    actual: item.actual,
    overBy: item.overBy,
    month: item.month,
  }));

  return {
    range: { start, end, label },
    currency: CURRENCY,
    summary: {
      totalIncome,
      totalExpenses,
      netCashflow: totalIncome - totalExpenses,
      transactionCount: included.length,
      topCategory: categories[0] ? { ...categories[0] } : null,
      topMerchant: merchants[0] ? { ...merchants[0] } : null,
    },
    categories,
    merchants,
    monthly,
    envelopesOverBudget,
  };
}

function isWithinRange(date, start, end) {
  if (!start || !end) {
    return true;
  }
  const key = String(date || "").slice(0, 10);
  return key >= start && key <= end;
}

function buildMonthlyForRange(transactions) {
  const byMonth = new Map();

  for (const transaction of transactions) {
    const month = String(transaction.transactionDate || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) {
      continue;
    }

    const entry = byMonth.get(month) || { month, income: 0, expenses: 0, transactionCount: 0 };
    if (transaction.isIncome) {
      entry.income += transaction.amount;
    } else {
      entry.expenses += transaction.amount;
    }
    entry.transactionCount += 1;
    byMonth.set(month, entry);
  }

  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
}

function monthsInRange(start, end) {
  const [startYear, startMonth] = start.split("-").map(Number);
  const [endYear, endMonth] = end.split("-").map(Number);

  const months = [];
  const cursor = new Date(startYear, startMonth - 1, 1);
  const last = new Date(endYear, endMonth - 1, 1);

  while (cursor <= last) {
    months.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`);
    cursor.setMonth(cursor.getMonth() + 1);
  }

  return months;
}
