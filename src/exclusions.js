import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const EXCLUSIONS_VERSION = 1;

export const EXCLUSION_TYPES = ["transaction", "category", "merchant"];

const typeToListKey = {
  transaction: "transactions",
  category: "categories",
  merchant: "merchants",
};

export function getExclusionsFilePath() {
  const cacheDir =
    process.env.BUDGET_BUDDY_CACHE_DIR ||
    path.join(os.homedir(), ".budget-buddy", "cache");

  return path.join(cacheDir, "exclusions.json");
}

export function createEmptyExclusions() {
  return {
    version: EXCLUSIONS_VERSION,
    transactions: [],
    categories: [],
    merchants: [],
  };
}

export function normalizeExclusions(exclusions = {}) {
  const source = exclusions && typeof exclusions === "object" ? exclusions : {};

  return {
    version: source.version || EXCLUSIONS_VERSION,
    transactions: toStringList(source.transactions),
    categories: toStringList(source.categories),
    merchants: toStringList(source.merchants),
  };
}

export async function readExclusions() {
  const filePath = getExclusionsFilePath();

  try {
    const raw = await fs.readFile(filePath, "utf8");
    return normalizeExclusions(JSON.parse(raw));
  } catch (error) {
    if (error.code === "ENOENT") {
      return createEmptyExclusions();
    }

    throw error;
  }
}

export async function writeExclusions(exclusions) {
  const filePath = getExclusionsFilePath();
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });

  const nextExclusions = {
    ...normalizeExclusions(exclusions),
    version: EXCLUSIONS_VERSION,
  };

  const tempPath = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(tempPath, `${JSON.stringify(nextExclusions, null, 2)}\n`, {
    mode: 0o600,
  });
  await fs.rename(tempPath, filePath);

  return nextExclusions;
}

export function getExclusionReason(transaction, exclusions) {
  if (!transaction || typeof transaction !== "object") {
    return null;
  }

  const rules = normalizeExclusions(exclusions);

  if (transaction.id != null && rules.transactions.includes(String(transaction.id))) {
    return "transaction";
  }

  if (transaction.categoryLabel != null && rules.categories.includes(String(transaction.categoryLabel))) {
    return "category";
  }

  if (transaction.businessName != null && rules.merchants.includes(String(transaction.businessName))) {
    return "merchant";
  }

  return null;
}

export function isTransactionExcluded(transaction, exclusions) {
  return getExclusionReason(transaction, exclusions) !== null;
}

export function validateExclusionRequest(body = {}) {
  const { type } = body;
  if (typeof type !== "string" || !EXCLUSION_TYPES.includes(type)) {
    const error = new Error("Invalid exclusion type.");
    error.statusCode = 400;
    throw error;
  }

  const value = typeof body.value === "string" ? body.value.trim() : "";
  if (!value) {
    const error = new Error("Exclusion value is required.");
    error.statusCode = 400;
    throw error;
  }

  if (body.excluded !== undefined && typeof body.excluded !== "boolean") {
    const error = new Error("Exclusion flag must be a boolean.");
    error.statusCode = 400;
    throw error;
  }

  const excluded = body.excluded === undefined ? true : body.excluded;

  return { type, value, excluded };
}

export function applyExclusionChange(exclusions, { type, value, excluded }) {
  const next = normalizeExclusions(exclusions);
  const listKey = typeToListKey[type];
  const values = new Set(next[listKey]);

  if (excluded) {
    values.add(value);
  } else {
    values.delete(value);
  }

  next[listKey] = [...values];

  return next;
}

function toStringList(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set();
  const result = [];

  for (const item of value) {
    if (item == null) {
      continue;
    }

    const stringItem = String(item);
    if (!seen.has(stringItem)) {
      seen.add(stringItem);
      result.push(stringItem);
    }
  }

  return result;
}
