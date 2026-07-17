import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const CACHE_VERSION = 1;

export function getCacheFilePath() {
  const cacheDir =
    process.env.BUDGET_BUDDY_CACHE_DIR ||
    path.join(os.homedir(), ".budget-buddy", "cache");

  return path.join(cacheDir, "riseup-cache.json");
}

export async function readCache() {
  const filePath = getCacheFilePath();

  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);

    return {
      version: parsed.version || CACHE_VERSION,
      createdAt: parsed.createdAt || new Date().toISOString(),
      updatedAt: parsed.updatedAt || null,
      months: parsed.months || {},
    };
  } catch (error) {
    if (error.code === "ENOENT") {
      return createEmptyCache();
    }

    throw error;
  }
}

export async function writeCache(cache) {
  const filePath = getCacheFilePath();
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });

  const nextCache = {
    ...cache,
    version: CACHE_VERSION,
    updatedAt: new Date().toISOString(),
  };

  const tempPath = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(tempPath, `${JSON.stringify(nextCache, null, 2)}\n`, {
    mode: 0o600,
  });
  await fs.rename(tempPath, filePath);

  return nextCache;
}

export async function clearCache() {
  const filePath = getCacheFilePath();

  try {
    await fs.rm(filePath, { force: true });
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }
}

export function createEmptyCache() {
  return {
    version: CACHE_VERSION,
    createdAt: new Date().toISOString(),
    updatedAt: null,
    months: {},
  };
}

export function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function getRecentMonths(count, fromDate = new Date()) {
  const months = [];
  const cursor = new Date(fromDate.getFullYear(), fromDate.getMonth(), 1);

  for (let index = 0; index < count; index += 1) {
    months.push(monthKey(cursor));
    cursor.setMonth(cursor.getMonth() - 1);
  }

  return months;
}

export function getOlderMonths(cache, count) {
  const cachedMonths = Object.keys(cache.months).sort();
  if (cachedMonths.length === 0) {
    return getRecentMonths(count);
  }

  const [year, month] = cachedMonths[0].split("-").map(Number);
  const cursor = new Date(year, month - 2, 1);
  const months = [];

  for (let index = 0; index < count; index += 1) {
    months.push(monthKey(cursor));
    cursor.setMonth(cursor.getMonth() - 1);
  }

  return months;
}

export function normalizeMonth(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error(`Invalid month "${month}". Expected YYYY-MM.`);
  }

  return month;
}
