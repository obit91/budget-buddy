// Config store + loader for the user-configured AI-insights agent.
//
// The agent command normally reads the prompt on stdin and writes insights to
// stdout (see src/insightsAgent.js). Known argv-only agents may receive a
// read-time default args template containing "{prompt}" when the user supplied
// no args. This intentionally does NOT rewrite the stored descriptor.
//
// This module owns the canonical on-disk config and the env overrides, mirroring
// the persistence discipline of src/patStore.js / src/cache.js (atomic
// temp+rename, 0o600 file, 0o700 dir, BUDGET_BUDDY_CACHE_DIR honored).
//
// Nothing here executes anything or touches secrets: it only reads/writes a
// small JSON descriptor { command, args[], timeoutMs?, label? }. The default is
// UNCONFIGURED — we never guess a command, because the feature must support any
// agent and cannot assume one is installed.

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const CONFIG_VERSION = 1;

export const INSIGHTS_CMD_ENV = "BUDGET_BUDDY_INSIGHTS_CMD";
export const INSIGHTS_ARGS_ENV = "BUDGET_BUDDY_INSIGHTS_ARGS";

export const DEFAULT_INSIGHTS_TIMEOUT_MS = 60_000;
// Sane bounds for a configurable timeout: at least 1s, at most 10 minutes.
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 600_000;

const MAX_COMMAND_LENGTH = 4096;
const MAX_ARGS = 64;
const MAX_ARG_LENGTH = 4096;
const MAX_LABEL_LENGTH = 200;

const PROMPT_ARG_PLACEHOLDER = "{prompt}";
const KNOWN_ARGV_PROMPT_AGENT_DEFAULT_ARGS = new Map([
  ["copilot", ["--prompt", PROMPT_ARG_PLACEHOLDER, "--allow-all-tools"]],
]);

export function getInsightsConfigFilePath() {
  const cacheDir =
    process.env.BUDGET_BUDDY_CACHE_DIR ||
    path.join(os.homedir(), ".budget-buddy", "cache");

  return path.join(cacheDir, "insights-agent.json");
}

/**
 * Resolve the effective insights-agent configuration.
 *
 * Env overrides win over the on-disk file. When neither is present the feature
 * is unconfigured. Never throws on a malformed file/env — a bad descriptor is
 * treated as "not configured" rather than breaking the endpoint.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<{ configured: boolean, command: string|null, args: string[],
 *   timeoutMs: number, label: string|null, source: "env"|"file"|"none" }>}
 */
export async function getInsightsConfig(env = process.env) {
  const envConfig = readEnvConfig(env);
  if (envConfig) {
    return { configured: true, source: "env", ...envConfig };
  }

  const fileConfig = await readFileConfig();
  if (fileConfig) {
    return { configured: true, source: "file", ...fileConfig };
  }

  return {
    configured: false,
    source: "none",
    command: null,
    args: [],
    timeoutMs: DEFAULT_INSIGHTS_TIMEOUT_MS,
    label: null,
  };
}

/**
 * Validate a POST /api/insights/config body into a normalized descriptor.
 * Throws an Error with statusCode 400 on any invalid input.
 *
 * @param {object} body
 * @returns {{ command: string, args: string[], timeoutMs: number, label: string|null }}
 */
export function validateInsightsConfigInput(body = {}) {
  const source = body && typeof body === "object" ? body : {};

  if (typeof source.command !== "string" || source.command.trim() === "") {
    throw badRequest("A command is required.");
  }
  const command = source.command.trim();
  if (command.length > MAX_COMMAND_LENGTH) {
    throw badRequest("The command is too long.");
  }

  let args = [];
  if (source.args !== undefined) {
    if (!Array.isArray(source.args) || source.args.length > MAX_ARGS) {
      throw badRequest("args must be an array of strings.");
    }
    for (const arg of source.args) {
      if (typeof arg !== "string" || arg.length > MAX_ARG_LENGTH) {
        throw badRequest("args must be an array of strings.");
      }
    }
    args = [...source.args];
  }

  let timeoutMs = DEFAULT_INSIGHTS_TIMEOUT_MS;
  if (source.timeoutMs !== undefined) {
    if (
      typeof source.timeoutMs !== "number" ||
      !Number.isInteger(source.timeoutMs) ||
      source.timeoutMs < MIN_TIMEOUT_MS ||
      source.timeoutMs > MAX_TIMEOUT_MS
    ) {
      throw badRequest("timeoutMs must be a positive integer within the allowed range.");
    }
    timeoutMs = source.timeoutMs;
  }

  let label = null;
  if (source.label !== undefined) {
    if (typeof source.label !== "string" || source.label.length > MAX_LABEL_LENGTH) {
      throw badRequest("label must be a short string.");
    }
    const trimmed = source.label.trim();
    label = trimmed === "" ? null : trimmed;
  }

  return { command, args, timeoutMs, label };
}

/**
 * Persist a validated descriptor atomically (temp file + rename), dir 0o700 /
 * file 0o600. The stored label is always populated (derived from the command
 * basename when omitted) so readers get a stable display name.
 *
 * @param {{ command: string, args?: string[], timeoutMs?: number, label?: string|null }} config
 * @returns {Promise<{ command: string, args: string[], timeoutMs: number, label: string }>}
 */
export async function writeInsightsConfig(config) {
  const command = typeof config?.command === "string" ? config.command.trim() : "";
  if (command === "") {
    throw new Error("Cannot store an insights agent without a command.");
  }

  const args = Array.isArray(config?.args)
    ? config.args.filter((item) => typeof item === "string")
    : [];
  const timeoutMs = clampTimeout(config?.timeoutMs);
  const label = deriveLabel(config?.label, command);

  const payload = { version: CONFIG_VERSION, command, args, timeoutMs, label };

  const filePath = getInsightsConfigFilePath();
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });

  const tempPath = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(tempPath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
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

  return { command, args, timeoutMs, label };
}

function readEnvConfig(env) {
  const rawCommand = env[INSIGHTS_CMD_ENV];
  if (typeof rawCommand !== "string" || rawCommand.trim() === "") {
    return null;
  }

  const command = rawCommand.trim();
  let args = [];
  const rawArgs = env[INSIGHTS_ARGS_ENV];
  if (typeof rawArgs === "string" && rawArgs.trim() !== "") {
    try {
      const parsed = JSON.parse(rawArgs);
      if (Array.isArray(parsed)) {
        args = parsed.filter((item) => typeof item === "string");
      }
    } catch {
      // Malformed env args: fall back to no args rather than failing hard.
      args = [];
    }
  }

  return {
    command,
    args: resolveReadTimeArgs(command, args),
    timeoutMs: DEFAULT_INSIGHTS_TIMEOUT_MS,
    label: deriveLabel(null, command),
  };
}

async function readFileConfig() {
  const filePath = getInsightsConfigFilePath();

  let raw;
  try {
    raw = await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      return null;
    }
    throw error;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object") {
    return null;
  }

  const command = typeof parsed.command === "string" ? parsed.command.trim() : "";
  if (command === "") {
    return null;
  }

  const args = Array.isArray(parsed.args)
    ? parsed.args.filter((item) => typeof item === "string")
    : [];

  return {
    command,
    args: resolveReadTimeArgs(command, args),
    timeoutMs: clampTimeout(parsed.timeoutMs),
    label: deriveLabel(parsed.label, command),
  };
}

function resolveReadTimeArgs(command, args) {
  if (args.length > 0) {
    return args;
  }

  const defaults = KNOWN_ARGV_PROMPT_AGENT_DEFAULT_ARGS.get(normalizeCommandBasename(command));
  return defaults ? [...defaults] : args;
}

function normalizeCommandBasename(command) {
  return (command.split(/[\\/]/).pop() || command)
    .replace(/\.(?:exe|cmd|ps1|bat)$/i, "")
    .toLowerCase();
}

function deriveLabel(label, command) {
  if (typeof label === "string" && label.trim() !== "") {
    return label.trim().slice(0, MAX_LABEL_LENGTH);
  }
  return path.basename(command) || command;
}

function clampTimeout(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.min(Math.max(Math.trunc(value), MIN_TIMEOUT_MS), MAX_TIMEOUT_MS);
  }
  return DEFAULT_INSIGHTS_TIMEOUT_MS;
}

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}
