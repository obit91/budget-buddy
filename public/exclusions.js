const EXCLUSION_LIST_KEYS = ["transactions", "categories", "merchants"];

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
