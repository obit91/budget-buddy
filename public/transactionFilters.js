export function getTransactionCategories(transactions) {
  return [...new Set(transactions.map((transaction) => transaction.categoryLabel).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b),
  );
}

export function applyTransactionFilters(transactions, filters) {
  const query = String(filters.query || "").trim().toLowerCase();
  const minAmount = parseAmount(filters.minAmount);
  const maxAmount = parseAmount(filters.maxAmount);
  const range = getDateRange(filters);

  return transactions.filter((transaction) => {
    const amount = Math.abs(Number(transaction.amount || 0));
    const actualType = normalizeActualType(transaction.actualType);
    const haystack = `${transaction.businessName || ""} ${transaction.categoryLabel || ""}`.toLowerCase();

    return (
      matchesDateFilter(transaction, filters, range) &&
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

export function sortTransactions(transactions, sort) {
  const key = sort?.key || "date";
  const direction = sort?.direction === "asc" ? 1 : -1;
  const accessors = {
    date: (transaction) => transaction.transactionDate || "",
    merchant: (transaction) => transaction.businessName || "",
    category: (transaction) => transaction.categoryLabel || "",
    type: (transaction) => normalizeActualType(transaction.actualType),
    amount: (transaction) => Number(transaction.amount || 0),
  };
  const accessor = accessors[key] || accessors.date;

  return [...transactions].sort((left, right) => {
    const leftValue = accessor(left);
    const rightValue = accessor(right);
    const comparison =
      typeof leftValue === "number" && typeof rightValue === "number"
        ? leftValue - rightValue
        : String(leftValue).localeCompare(String(rightValue), undefined, { numeric: true });

    if (comparison !== 0) {
      return comparison * direction;
    }

    return String(left.transactionDate || "").localeCompare(String(right.transactionDate || "")) * -1;
  });
}

export function getPresetDateRange(preset, today = new Date()) {
  const end = dateKey(today);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  switch (preset) {
    case "1d":
      start.setDate(start.getDate() - 1);
      break;
    case "1w":
      start.setDate(start.getDate() - 7);
      break;
    case "1m":
      start.setMonth(start.getMonth() - 1);
      break;
    case "6m":
      start.setMonth(start.getMonth() - 6);
      break;
    case "12m":
      start.setMonth(start.getMonth() - 12);
      break;
    case "3m":
    default:
      start.setMonth(start.getMonth() - 3);
      break;
  }

  return { start: dateKey(start), end };
}

export function parseDisplayDateRange(value) {
  const match = String(value || "")
    .trim()
    .match(/^(\d{2})\.(\d{2})\.(\d{4})\s+to\s+(\d{2})\.(\d{2})\.(\d{4})$/i);

  if (!match) {
    return null;
  }

  const [, startDay, startMonth, startYear, endDay, endMonth, endYear] = match;
  const start = toDateKey(startYear, startMonth, startDay);
  const end = toDateKey(endYear, endMonth, endDay);

  if (!start || !end || start > end) {
    return null;
  }

  return { start, end };
}

export function formatDisplayDateRange(range) {
  if (!range?.start || !range?.end) {
    return "";
  }

  return `${formatDisplayDate(range.start)} to ${formatDisplayDate(range.end)}`;
}

function normalizeActualType(actualType) {
  return actualType === "fixed" ? "fixed" : "variable";
}

function matchesDateFilter(transaction, filters, range) {
  if (filters.dateMode === "range") {
    const transactionDate = String(transaction.transactionDate || "").slice(0, 10);
    return !range || (transactionDate >= range.start && transactionDate <= range.end);
  }

  return !filters.month || transaction.cashflowDate === filters.month;
}

function getDateRange(filters) {
  if (filters.dateMode !== "range") {
    return null;
  }

  if (filters.rangePreset === "custom") {
    return parseDisplayDateRange(filters.customDateRange);
  }

  return getPresetDateRange(filters.rangePreset || "3m", filters.today);
}

function parseAmount(value) {
  if (value === "" || value === null || value === undefined) {
    return null;
  }

  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

function toDateKey(year, month, day) {
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  if (
    date.getFullYear() !== Number(year) ||
    date.getMonth() !== Number(month) - 1 ||
    date.getDate() !== Number(day)
  ) {
    return null;
  }

  return dateKey(date);
}

function formatDisplayDate(date) {
  const [year, month, day] = String(date).split("-");
  return `${day}.${month}.${year}`;
}
