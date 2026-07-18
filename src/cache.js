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

// Serializes all cache-file access within this process. Windows fails an atomic
// rename over a destination that is concurrently open — even for reading — so a
// writeCache rename must never overlap a readCache/clearCache. A single
// in-process queue guarantees that ordering; renameWithRetry then only has to
// absorb rare *external* locks (antivirus, search indexer). Reads and writes are
// individually fast, so queueing them adds negligible latency.
let cacheQueue = Promise.resolve();

function withCacheLock(task) {
  const result = cacheQueue.then(task, task);
  cacheQueue = result.then(noop, noop);
  return result;
}

function noop() {}

export function readCache() {
  return withCacheLock(readCacheUnlocked);
}

export function writeCache(cache) {
  return withCacheLock(() => writeCacheUnlocked(cache));
}

export function clearCache() {
  return withCacheLock(clearCacheUnlocked);
}

async function readCacheUnlocked() {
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

async function writeCacheUnlocked(cache) {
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

  try {
    await renameWithRetry(tempPath, filePath);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }

  return nextCache;
}

// Windows can transiently fail an atomic rename over an existing file with
// EPERM/EBUSY/EACCES when a concurrent reader (e.g. /api/dashboard or
// /api/status polling) or antivirus briefly holds the destination open. Those
// handles are held only momentarily, so a few short retries let the rename
// land. POSIX renames over an open file just fine and takes the first-try fast
// path.
export async function renameWithRetry(from, to, options = {}) {
  const { attempts = 10, baseDelayMs = 40, rename = fs.rename, delay = sleep } = options;

  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const transient =
        error && (error.code === "EPERM" || error.code === "EBUSY" || error.code === "EACCES");
      if (!transient || attempt >= attempts) {
        throw error;
      }
      await delay(baseDelayMs * attempt);
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function clearCacheUnlocked() {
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
