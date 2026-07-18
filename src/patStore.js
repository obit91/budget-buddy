import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const PAT_ENV_NAME = "RISEUP_PAT";

const MAX_STORED_PAT_BYTES = 64 * 1024;

export function getPatFilePath() {
  const cacheDir =
    process.env.BUDGET_BUDDY_CACHE_DIR ||
    path.join(os.homedir(), ".budget-buddy", "cache");

  return path.join(cacheDir, "riseup-pat");
}

export async function readStoredPat() {
  const filePath = getPatFilePath();

  try {
    const raw = await fs.readFile(filePath, "utf8");
    const pat = raw.trim();
    return pat === "" ? null : pat;
  } catch (error) {
    if (error.code === "ENOENT") {
      return null;
    }

    throw error;
  }
}

export async function writeStoredPat(pat) {
  const value = typeof pat === "string" ? pat.trim() : "";
  if (value === "") {
    throw new Error("Cannot store an empty RiseUp token.");
  }

  if (Buffer.byteLength(value, "utf8") > MAX_STORED_PAT_BYTES) {
    throw new Error("RiseUp token is too large to store.");
  }

  const filePath = getPatFilePath();
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });

  const tempPath = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(tempPath, value, { mode: 0o600 });
  try {
    await fs.rename(tempPath, filePath);
  } catch (error) {
    try {
      await fs.unlink(tempPath);
    } catch {
      // Best-effort cleanup; ignore if the temp file is already gone.
    }
    throw error;
  }

  return filePath;
}

export function applyPatToEnv(pat, env = process.env) {
  if (typeof pat !== "string") {
    return false;
  }

  const value = pat.trim();
  if (value === "") {
    return false;
  }

  env[PAT_ENV_NAME] = value;
  return true;
}

export async function loadStoredPatIntoEnv(env = process.env) {
  const existing = env[PAT_ENV_NAME];
  if (typeof existing === "string" && existing.trim() !== "") {
    return false;
  }

  const stored = await readStoredPat();
  if (!stored) {
    return false;
  }

  return applyPatToEnv(stored, env);
}
