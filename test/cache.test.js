import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { renameWithRetry, writeCache, readCache } from "../src/cache.js";

test("renameWithRetry retries transient Windows lock errors then succeeds", async () => {
  let calls = 0;
  const delays = [];
  const rename = async () => {
    calls += 1;
    if (calls < 3) {
      const error = new Error("operation not permitted");
      error.code = "EPERM";
      throw error;
    }
  };

  await renameWithRetry("from.tmp", "to.json", {
    rename,
    delay: async (ms) => delays.push(ms),
  });

  assert.equal(calls, 3);
  assert.deepEqual(delays, [40, 80]);
});

test("renameWithRetry rethrows non-transient errors on the first attempt", async () => {
  let calls = 0;
  const rename = async () => {
    calls += 1;
    const error = new Error("no such file");
    error.code = "ENOENT";
    throw error;
  };

  await assert.rejects(
    () => renameWithRetry("from.tmp", "to.json", { rename, delay: async () => {} }),
    /no such file/,
  );
  assert.equal(calls, 1);
});

test("renameWithRetry gives up after the attempt budget on a persistent lock", async () => {
  let calls = 0;
  const rename = async () => {
    calls += 1;
    const error = new Error("busy");
    error.code = "EBUSY";
    throw error;
  };

  await assert.rejects(
    () => renameWithRetry("from.tmp", "to.json", { attempts: 4, rename, delay: async () => {} }),
    /busy/,
  );
  assert.equal(calls, 4);
});

test("writeCache round-trips through readCache under BUDGET_BUDDY_CACHE_DIR", async (t) => {
  const original = process.env.BUDGET_BUDDY_CACHE_DIR;
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "bb-cache-"));
  process.env.BUDGET_BUDDY_CACHE_DIR = tempDir;

  t.after(async () => {
    if (original === undefined) {
      delete process.env.BUDGET_BUDDY_CACHE_DIR;
    } else {
      process.env.BUDGET_BUDDY_CACHE_DIR = original;
    }
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  const saved = await writeCache({ months: { "2026-07": { month: "2026-07" } } });
  assert.equal(saved.version, 1);
  assert.ok(saved.updatedAt);

  const loaded = await readCache();
  assert.deepEqual(loaded.months["2026-07"], { month: "2026-07" });
});
