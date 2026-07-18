import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { renameWithRetry } from "./cache.js";

const EXCLUSIONS_VERSION = 1;

export const EXCLUSION_TYPES = ["transaction", "category", "merchant"];

export const EXCLUSION_RESET_SCOPES = ["all", "transaction", "category", "merchant"];

const typeToListKey = {
  transaction: "transactions",
  category: "categories",
  merchant: "merchants",
};

const resetScopeToListKeys = {
  all: ["transactions", "categories", "merchants"],
  transaction: ["transactions"],
  category: ["categories"],
  merchant: ["merchants"],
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

// Serializes exclusions-file access within this process for the same reason as
// the cache: a writeExclusions rename must not overlap a concurrent
// readExclusions, or Windows rejects the atomic replace with EPERM.
let exclusionsQueue = Promise.resolve();

function withExclusionsLock(task) {
  const result = exclusionsQueue.then(task, task);
  exclusionsQueue = result.then(noop, noop);
  return result;
}

function noop() {}

export function readExclusions() {
  return withExclusionsLock(readExclusionsUnlocked);
}

export function writeExclusions(exclusions) {
  return withExclusionsLock(() => writeExclusionsUnlocked(exclusions));
}

async function readExclusionsUnlocked() {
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

async function writeExclusionsUnlocked(exclusions) {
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

  try {
    await renameWithRetry(tempPath, filePath);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }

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

export function validateExclusionResetRequest(body = {}) {
  const scope = typeof body.scope === "string" ? body.scope.trim() : "";
  if (!EXCLUSION_RESET_SCOPES.includes(scope)) {
    const error = new Error("Invalid exclusion reset scope.");
    error.statusCode = 400;
    throw error;
  }

  return { scope };
}

export function applyExclusionReset(exclusions, { scope }) {
  const next = normalizeExclusions(exclusions);
  const listKeys = resetScopeToListKeys[scope] || [];

  for (const listKey of listKeys) {
    next[listKey] = [];
  }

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
