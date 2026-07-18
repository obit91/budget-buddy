import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {
  applyPatToEnv,
  getPatFilePath,
  loadStoredPatIntoEnv,
  readStoredPat,
  writeStoredPat,
} from "../src/patStore.js";

function useTempCacheDir(t) {
  const originalCacheDir = process.env.BUDGET_BUDDY_CACHE_DIR;
  const tempDir = path.join(
    process.cwd(),
    `.tmp-patstore-test-${process.pid}-${Math.random().toString(36).slice(2)}`,
  );
  process.env.BUDGET_BUDDY_CACHE_DIR = tempDir;

  t.after(async () => {
    if (originalCacheDir === undefined) {
      delete process.env.BUDGET_BUDDY_CACHE_DIR;
    } else {
      process.env.BUDGET_BUDDY_CACHE_DIR = originalCacheDir;
    }
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  return tempDir;
}

test("PAT store round-trips atomically under BUDGET_BUDDY_CACHE_DIR", async (t) => {
  const tempDir = useTempCacheDir(t);

  assert.equal(getPatFilePath(), path.join(tempDir, "riseup-pat"));
  assert.equal(await readStoredPat(), null);

  const filePath = await writeStoredPat("  riseup-secret-token  ");
  assert.equal(filePath, path.join(tempDir, "riseup-pat"));

  assert.equal(await readStoredPat(), "riseup-secret-token");

  const raw = await fs.readFile(filePath, "utf8");
  assert.equal(raw, "riseup-secret-token");
});

test("PAT store applies strict permissions where the platform supports them", async (t) => {
  const tempDir = useTempCacheDir(t);
  await writeStoredPat("perm-check-token");

  if (process.platform === "win32") {
    t.skip("POSIX permission bits are not enforced on Windows");
    return;
  }

  const fileStat = await fs.stat(path.join(tempDir, "riseup-pat"));
  const dirStat = await fs.stat(tempDir);
  assert.equal(fileStat.mode & 0o777, 0o600);
  assert.equal(dirStat.mode & 0o777, 0o700);
});

test("PAT store cleans up the temp file when the rename fails", async (t) => {
  const tempDir = useTempCacheDir(t);

  // Force fs.rename to fail by occupying the destination path with a directory.
  await fs.mkdir(getPatFilePath(), { recursive: true });

  await assert.rejects(() => writeStoredPat("token-that-cannot-land"));

  const leftovers = (await fs.readdir(tempDir)).filter((name) =>
    name.endsWith(".tmp"),
  );
  assert.deepEqual(leftovers, []);
});

test("PAT store rejects empty or whitespace-only tokens", async (t) => {
  useTempCacheDir(t);

  await assert.rejects(() => writeStoredPat("   "), /empty RiseUp token/);
  await assert.rejects(() => writeStoredPat(""), /empty RiseUp token/);
  await assert.rejects(() => writeStoredPat(undefined), /empty RiseUp token/);
});

test("applyPatToEnv sets the trimmed token and rejects blanks", () => {
  const env = {};
  assert.equal(applyPatToEnv("  token-value  ", env), true);
  assert.equal(env.RISEUP_PAT, "token-value");

  assert.equal(applyPatToEnv("   ", env), false);
  assert.equal(applyPatToEnv(undefined, env), false);
  assert.equal(env.RISEUP_PAT, "token-value");
});

test("loadStoredPatIntoEnv loads only when the env is empty", async (t) => {
  useTempCacheDir(t);
  await writeStoredPat("stored-token");

  const emptyEnv = {};
  assert.equal(await loadStoredPatIntoEnv(emptyEnv), true);
  assert.equal(emptyEnv.RISEUP_PAT, "stored-token");

  const presetEnv = { RISEUP_PAT: "already-set" };
  assert.equal(await loadStoredPatIntoEnv(presetEnv), false);
  assert.equal(presetEnv.RISEUP_PAT, "already-set");
});

test("loadStoredPatIntoEnv is a no-op when nothing is stored", async (t) => {
  useTempCacheDir(t);

  const env = {};
  assert.equal(await loadStoredPatIntoEnv(env), false);
  assert.equal("RISEUP_PAT" in env, false);
});
