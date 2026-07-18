import {
  createEmptyExclusions,
  getExclusionReason,
  isTransactionExcluded,
  normalizeExclusions,
} from "./exclusions.js";

export function buildDashboard(cache, exclusions = createEmptyExclusions()) {
  const rules = normalizeExclusions(exclusions);
  const months = Object.keys(cache.months).sort().reverse();
  const rawTransactions = months.flatMap((month) =>
    normalizeTransactions(cache.months[month]?.transactions, month),
  );

  // visibleTransactions: every cached transaction minus the credit-card-payment
  // artifacts. These still appear in the Transactions tab and Breakdown lists,
  // annotated with their user-exclusion state.
  const visibleTransactions = excludeCreditCardPaymentTransactions(rawTransactions).map(
    (transaction) => {
      const excludedReason = getExclusionReason(transaction, rules);
      return {
        ...transaction,
        excluded: excludedReason !== null,
        excludedReason,
      };
    },
  );

  // includedTransactions: the visible transactions that are NOT user-excluded.
  // Only these feed cash-flow (summary), monthly trends, and insights.
  const includedTransactions = visibleTransactions.filter((transaction) => !transaction.excluded);
  const expenseTransactions = includedTransactions.filter((transaction) => !transaction.isIncome);
  const incomeTransactions = includedTransactions.filter((transaction) => transaction.isIncome);
  const totalExpenses = sum(expenseTransactions.map((transaction) => transaction.amount));
  const totalIncome = sum(incomeTransactions.map((transaction) => transaction.amount));
  const categoryTotals = groupTotals(expenseTransactions, "categoryLabel");
  const merchantTotals = groupTotals(expenseTransactions, "businessName");

  // Breakdown rank lists are built from ALL visible expenses (including
  // user-excluded ones) so excluded items still show, flagged for the UI.
  const visibleExpenseTransactions = visibleTransactions.filter(
    (transaction) => !transaction.isIncome,
  );
  const categories = annotateRankItems(
    groupTotals(visibleExpenseTransactions, "categoryLabel"),
    rules.categories,
  ).slice(0, 12);
  const merchants = annotateRankItems(
    groupTotals(visibleExpenseTransactions, "businessName"),
    rules.merchants,
  ).slice(0, 12);

  const monthly = buildMonthlySummary(months, cache, rules);
  const envelopeInsights = buildEnvelopeInsights(months, cache);
  const topCategory = categoryTotals[0] || null;
  const topMerchant = merchantTotals[0] || null;

  return {
    cache: {
      updatedAt: cache.updatedAt,
      monthCount: months.length,
      months,
    },
    summary: {
      totalIncome,
      totalExpenses,
      netCashflow: totalIncome - totalExpenses,
      transactionCount: includedTransactions.length,
      averageMonthlyExpense: months.length ? totalExpenses / months.length : 0,
      topCategory,
      topMerchant,
    },
    insights: [
      ...buildSinkInsights(categoryTotals, merchantTotals, totalExpenses),
      ...buildTrendInsights(monthly),
      ...envelopeInsights,
      ...buildFixedVariableInsights(expenseTransactions),
    ].slice(0, 10),
    categories,
    merchants,
    monthly,
    exclusions: rules,
    transactions: visibleTransactions.sort((a, b) =>
      b.transactionDate.localeCompare(a.transactionDate),
    ),
  };
}

function annotateRankItems(rankItems, excludedNames) {
  const excludedSet = new Set(excludedNames);

  return rankItems.map((item) => ({
    ...item,
    excluded: excludedSet.has(item.name),
  }));
}

export function normalizeTransactions(rawTransactions = [], fallbackMonth) {
  if (!Array.isArray(rawTransactions)) {
    return [];
  }

  return rawTransactions.map((transaction) => {
    const date = String(transaction.transactionDate || `${fallbackMonth}-01`).slice(0, 10);

    return {
      id: transaction.transactionId || `${date}-${transaction.businessName}-${transaction.amount}`,
      transactionDate: date,
      billingDate: String(transaction.billingDate || date).slice(0, 10),
      cashflowDate: transaction.cashflowDate || fallbackMonth,
      businessName: transaction.businessName || "Unknown merchant",
      isIncome: Boolean(transaction.isIncome),
      amount: Number(transaction.amount || transaction.billingAmount || transaction.incomeAmount || 0),
      accountNickname: transaction.accountNickname || null,
      isInstallment: Boolean(transaction.isInstallment),
      installmentNumber: transaction.installmentNumber || transaction.paymentNumber || null,
      totalNumberOfInstallments:
        transaction.totalNumberOfInstallments || transaction.totalNumberOfPayments || null,
      isPostponed: Boolean(transaction.isPostponed),
      sourceType: transaction.sourceType || null,
      actualType: transaction.actualType || (transaction.commitmentId ? "fixed" : "variable"),
      categoryLabel: transaction.categoryLabel || transaction.expense || "אחר",
      categoryType: transaction.categoryType || "other",
    };
  });
}

function buildMonthlySummary(months, cache, rules = createEmptyExclusions()) {
  return months
    .map((month) => {
      const transactions = excludeCreditCardPaymentTransactions(
        normalizeTransactions(cache.months[month]?.transactions, month),
      ).filter((transaction) => !isTransactionExcluded(transaction, rules));
      const expenses = transactions.filter((transaction) => !transaction.isIncome);
      const income = transactions.filter((transaction) => transaction.isIncome);

      return {
        month,
        income: sum(income.map((transaction) => transaction.amount)),
        expenses: sum(expenses.map((transaction) => transaction.amount)),
        transactionCount: transactions.length,
      };
    })
    .reverse();
}

export function excludeCreditCardPaymentTransactions(transactions) {
  return transactions.filter((transaction) => !isCreditCardPaymentTransaction(transaction));
}

function isCreditCardPaymentTransaction(transaction) {
  if (transaction.isIncome || transaction.sourceType !== "checkingAccount") {
    return false;
  }

  const businessName = normalizeBusinessName(transaction.businessName);
  return creditCardPaymentBusinessNames.some((name) => businessName.includes(name));
}

const creditCardPaymentBusinessNames = [
  "כאל",
  "ישראכרט",
  "מקס איט",
  "cal",
  "isracard",
  "max it",
];

function normalizeBusinessName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildSinkInsights(categoryTotals, merchantTotals, totalExpenses) {
  const insights = [];
  const [topCategory] = categoryTotals;
  const [topMerchant] = merchantTotals;

  if (topCategory && totalExpenses > 0) {
    insights.push({
      type: "sink",
      title: `${topCategory.name} is the largest spending category`,
      body: `It represents ${formatPercent(topCategory.total / totalExpenses)} of cached expenses.`,
      amount: topCategory.total,
    });
  }

  if (topMerchant) {
    const repeatText =
      topMerchant.count >= 3
        ? `This merchant appears ${topMerchant.count} times in cached expenses.`
        : `This is the highest-spend merchant in the cached period (${topMerchant.count} transaction${topMerchant.count === 1 ? "" : "s"}).`;
    insights.push({
      type: "merchant",
      title: `${topMerchant.name} is the top merchant`,
      body: repeatText,
      amount: topMerchant.total,
    });
  }

  return insights;
}

function buildTrendInsights(monthly) {
  const currentMonth = monthKey(new Date());
  const completedMonths = monthly.filter((month) => month.month !== currentMonth);

  if (completedMonths.length < 2) {
    return [];
  }

  const previous = completedMonths.at(-2);
  const current = completedMonths.at(-1);
  const delta = current.expenses - previous.expenses;
  const direction = delta >= 0 ? "up" : "down";

  return [
    {
      type: "trend",
      title: `Completed monthly spending is ${direction}`,
      body: `${current.month} changed by ${formatCurrency(Math.abs(delta))} compared with ${previous.month}.`,
      amount: delta,
    },
  ];
}

function buildEnvelopeInsights(months, cache) {
  return collectEnvelopesOverBudget(months, cache)
    .slice(0, 3)
    .map((item) => ({
      type: "saving",
      title: `${item.name} exceeded plan`,
      body: `${item.month} was ${formatCurrency(item.overBy)} above the planned amount.`,
      amount: item.overBy,
    }));
}

// Range-scoped list of envelopes whose actual spend exceeded their planned
// amount, sorted by the largest overspend. Shared by buildEnvelopeInsights and
// the AI-insights context builder so both report the same over-budget figures.
export function collectEnvelopesOverBudget(months, cache) {
  return months
    .flatMap((month) => {
      const envelopes = cache.months[month]?.budget?.envelopes || [];

      return envelopes
        .filter((envelope) => Number(envelope.balancedAmount) < 0)
        .map((envelope) => {
          const actual = sum(
            (envelope.actuals || [])
              .filter((actualItem) => !actualItem.isIncome)
              .map((actualItem) => Number(actualItem.billingAmount || 0)),
          );
          const planned = Math.abs(Number(envelope.balancedAmount || 0));

          return {
            month,
            name: envelopeTitle(envelope),
            actual,
            planned,
            overBy: actual - planned,
          };
        });
    })
    .filter((item) => item.planned > 0 && item.overBy > 0)
    .sort((a, b) => b.overBy - a.overBy);
}

function buildFixedVariableInsights(expenseTransactions) {
  const fixed = sum(
    expenseTransactions
      .filter((transaction) => transaction.actualType === "fixed")
      .map((transaction) => transaction.amount),
  );
  const variable = sum(
    expenseTransactions
      .filter((transaction) => transaction.actualType !== "fixed")
      .map((transaction) => transaction.amount),
  );

  if (fixed === 0 && variable === 0) {
    return [];
  }

  return [
    {
      type: "mix",
      title: "Fixed vs. variable spending split",
      body: `${formatPercent(variable / (fixed + variable))} of cached expenses are marked variable or unclassified.`,
      amount: variable,
    },
  ];
}

function envelopeTitle(envelope) {
  return (
    envelope.name ||
    envelope.title ||
    envelope.label ||
    envelope.categoryLabel ||
    envelope.categoryName ||
    envelope.displayName ||
    "A budget envelope"
  );
}

export function groupTotals(transactions, key) {
  const totals = new Map();

  for (const transaction of transactions) {
    const name = transaction[key] || "Uncategorized";
    const current = totals.get(name) || { name, total: 0, count: 0 };
    current.total += transaction.amount;
    current.count += 1;
    totals.set(name, current);
  }

  return [...totals.values()].sort((a, b) => b.total - a.total);
}

export function sum(values) {
  return values.reduce((total, value) => total + Number(value || 0), 0);
}

function formatCurrency(value) {
  return new Intl.NumberFormat("he-IL", {
    style: "currency",
    currency: "ILS",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatPercent(value) {
  return new Intl.NumberFormat("en", {
    style: "percent",
    maximumFractionDigits: 0,
  }).format(value || 0);
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}
