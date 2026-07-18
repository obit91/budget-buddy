const EXCLUSION_LIST_KEYS = ["transactions", "categories", "merchants"];

export const EXCLUSION_RESET_SCOPES = ["all", "transaction", "category", "merchant"];

const resetScopeNouns = {
  all: "cash-flow exclusions",
  transaction: "excluded transactions",
  category: "excluded categories",
  merchant: "excluded merchants",
};

export function isExclusionResetScope(scope) {
  return EXCLUSION_RESET_SCOPES.includes(scope);
}

export function describeExclusionResetScope(scope) {
  return resetScopeNouns[scope] || "";
}

export function resetExclusionConfirmMessage(scope) {
  const noun = describeExclusionResetScope(scope);
  if (!noun) {
    return "";
  }

  return `Reset ${noun}? This brings the affected items back into cash flow.`;
}

export function resetExclusionSuccessMessage(scope) {
  const noun = describeExclusionResetScope(scope);
  if (!noun) {
    return "";
  }

  return `Reset ${noun}.`;
}

export function countExclusionsForScope(exclusions, scope) {
  if (scope === "all") {
    return countExclusions(exclusions);
  }

  const listKey = scope === "transaction" ? "transactions" : scope === "category" ? "categories" : scope === "merchant" ? "merchants" : null;
  if (!listKey || !exclusions || typeof exclusions !== "object") {
    return 0;
  }

  const list = exclusions[listKey];
  return Array.isArray(list) ? list.length : 0;
}

export function countExclusions(exclusions) {
  if (!exclusions || typeof exclusions !== "object") {
    return 0;
  }

  return EXCLUSION_LIST_KEYS.reduce((total, key) => {
    const list = exclusions[key];
    return total + (Array.isArray(list) ? list.length : 0);
  }, 0);
}

export function formatExclusionSummary(count) {
  const safeCount = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  if (safeCount === 0) {
    return "";
  }

  return `${safeCount} item${safeCount === 1 ? "" : "s"} excluded from cash flow`;
}

export function summarizeGroupExclusion(transactions, options = {}) {
  if (!Array.isArray(transactions)) {
    return { total: 0, excluded: 0 };
  }

  const { type, name } = options && typeof options === "object" ? options : {};
  const field = type === "category" ? "categoryLabel" : type === "merchant" ? "businessName" : null;
  if (!field) {
    return { total: 0, excluded: 0 };
  }

  return transactions.reduce(
    (summary, transaction) => {
      if (!transaction || transaction.isIncome || transaction[field] !== name) {
        return summary;
      }

      summary.total += 1;
      if (transaction.excluded === true) {
        summary.excluded += 1;
      }
      return summary;
    },
    { total: 0, excluded: 0 },
  );
}
