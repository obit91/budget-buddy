export function getTransactionCategories(transactions) {
  return [...new Set(transactions.map((transaction) => transaction.categoryLabel).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b),
  );
}

export function applyTransactionFilters(transactions, filters) {
  const query = String(filters.query || "").trim().toLowerCase();
  const minAmount = parseAmount(filters.minAmount);
  const maxAmount = parseAmount(filters.maxAmount);

  return transactions.filter((transaction) => {
    const amount = Math.abs(Number(transaction.amount || 0));
    const actualType = normalizeActualType(transaction.actualType);
    const haystack = `${transaction.businessName || ""} ${transaction.categoryLabel || ""}`.toLowerCase();

    return (
      (!filters.month || transaction.cashflowDate === filters.month) &&
      (!filters.type ||
        (filters.type === "income" ? transaction.isIncome : !transaction.isIncome)) &&
      (!filters.actualType || actualType === filters.actualType) &&
      (!filters.category || transaction.categoryLabel === filters.category) &&
      (minAmount === null || amount >= minAmount) &&
      (maxAmount === null || amount <= maxAmount) &&
      (!query || haystack.includes(query))
    );
  });
}

function normalizeActualType(actualType) {
  return actualType === "fixed" ? "fixed" : "variable";
}

function parseAmount(value) {
  if (value === "" || value === null || value === undefined) {
    return null;
  }

  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}
