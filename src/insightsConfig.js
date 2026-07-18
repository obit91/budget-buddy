// Config store + loader for AI-insights agents.
//
// v2 separates code-defined built-ins (GitHub Copilot CLI and Claude CLI) from
// user-managed custom CLI agents. Env overrides still win and are represented
// as an ephemeral custom agent. This module only reads/writes descriptors; child
// execution stays in src/insightsAgent.js.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  getBuiltInInsightsAgent,
  getBuiltInInsightsAgents,
  resolveBuiltInInsightsAgent,
  resolveCopilotInvocation,
} from "./insightsBuiltins.js";

const CONFIG_VERSION = 2;
const CUSTOM_PREFIX = "custom:";
const ENV_AGENT_ID = "env";
const ENV_SELECTED_ID = `${CUSTOM_PREFIX}${ENV_AGENT_ID}`;

export const INSIGHTS_CMD_ENV = "BUDGET_BUDDY_INSIGHTS_CMD";
export const INSIGHTS_ARGS_ENV = "BUDGET_BUDDY_INSIGHTS_ARGS";

export const DEFAULT_INSIGHTS_TIMEOUT_MS = 60_000;
export const COPILOT_INSIGHTS_TIMEOUT_MS = 120_000;

// Sane bounds for a configurable timeout: at least 1s, at most 10 minutes.
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 600_000;

const MAX_COMMAND_LENGTH = 4096;
const MAX_ARGS = 64;
const MAX_ARG_LENGTH = 4096;
const MAX_LABEL_LENGTH = 200;

const PROMPT_ARG_PLACEHOLDER = "{prompt}";
const COPILOT_DEFAULT_ARGS = ["--prompt", PROMPT_ARG_PLACEHOLDER, "--allow-all-tools"];

export function getInsightsConfigFilePath() {
  const cacheDir =
    process.env.BUDGET_BUDDY_CACHE_DIR ||
    path.join(os.homedir(), ".budget-buddy", "cache");

  return path.join(cacheDir, "insights-agent.json");
}

/**
 * Read the effective v2 config. Env overrides win and never throw.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<{ version: 2, selected: string|null, customAgents: Array<object>,
 *   source: "env"|"file"|"none", configured: boolean }>}
 */
export async function getInsightsConfig(env = process.env) {
  const envConfig = readEnvConfig(env);
  if (envConfig) {
    return envConfig;
  }

  const fileConfig = await readFileConfig();
  return withConfigured(fileConfig);
}

export async function getInsightsConfigSnapshot(env = process.env, deps = {}) {
  const [config, selected] = await Promise.all([
    getInsightsConfig(env),
    getSelectedInsightsAgent(env, deps),
  ]);
  const builtins = getBuiltInInsightsAgents(deps).map(toPublicBuiltInAgent);

  return {
    configured: Boolean(selected?.available),
    selected: selected ? toPublicSelectedAgent(selected) : null,
    builtins,
    customAgents: config.customAgents.map(toPublicCustomAgent),
  };
}

export async function getSelectedInsightsAgent(env = process.env, deps = {}) {
  const config = await getInsightsConfig(env);
  if (!config.selected) {
    return null;
  }

  const builtin = getBuiltInInsightsAgent(config.selected);
  if (builtin) {
    return resolveBuiltInInsightsAgent(config.selected, deps);
  }

  const customId = parseCustomSelection(config.selected);
  if (!customId) {
    return null;
  }

  const custom = config.customAgents.find((agent) => agent.id === customId);
  if (!custom) {
    return null;
  }

  return resolveCustomAgent(custom, deps);
}

export async function selectInsightsAgent(id) {
  const config = await readPersistentConfig();
  const selected = normalizeSelectionId(id);

  if (getBuiltInInsightsAgent(selected)) {
    config.selected = selected;
    return writeInsightsConfig(config);
  }

  const customId = parseCustomSelection(selected);
  if (!customId || !config.customAgents.some((agent) => agent.id === customId)) {
    throw badRequest("Unknown insights agent.");
  }

  config.selected = selected;
  return writeInsightsConfig(config);
}

export async function addCustomInsightsAgent(input) {
  const validated = validateInsightsConfigInput(input);
  const config = await readPersistentConfig();
  const builtInId = getBuiltInEquivalentAgentId(validated.command);
  if (builtInId) {
    config.selected = builtInId;
    await writeInsightsConfig(config);
    return toPublicBuiltInAgent(getBuiltInInsightsAgent(builtInId));
  }

  const existingIds = new Set(config.customAgents.map((agent) => agent.id));
  const id = generateCustomAgentId(validated, existingIds);
  const agent = {
    id,
    label: deriveLabel(validated.label, validated.command),
    command: validated.command,
    args: [...validated.args],
    timeoutMs: validated.timeoutMs,
  };

  config.customAgents.push(agent);
  config.selected = `${CUSTOM_PREFIX}${id}`;
  await writeInsightsConfig(config);

  return toPublicCustomAgent(agent);
}

export async function removeCustomInsightsAgent(id) {
  const normalized = normalizeSelectionId(id);

  if (getBuiltInInsightsAgent(normalized)) {
    throw badRequest("Built-in insights agents cannot be removed.");
  }

  const customId = parseCustomSelection(normalized);
  if (!customId || customId === ENV_AGENT_ID) {
    throw badRequest("Unknown custom insights agent.");
  }

  const config = await readPersistentConfig();
  const nextAgents = config.customAgents.filter((agent) => agent.id !== customId);
  if (nextAgents.length === config.customAgents.length) {
    throw badRequest("Unknown custom insights agent.");
  }

  config.customAgents = nextAgents;
  if (config.selected === `${CUSTOM_PREFIX}${customId}`) {
    config.selected = null;
  }

  return writeInsightsConfig(config);
}

/**
 * Validate a custom-agent descriptor into normalized command args.
 * Throws an Error with statusCode 400 on invalid input.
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
 * Persist a v2 config atomically. For compatibility, passing a legacy
 * {command,args,label,timeoutMs} descriptor writes it in the v2 shape.
 *
 * @param {object} config
 * @returns {Promise<{ version: 2, selected: string|null, customAgents: Array<object>,
 *   source: "file", configured: boolean }>}
 */
export async function writeInsightsConfig(config) {
  const normalized =
    config && (Array.isArray(config.customAgents) || "selected" in config)
      ? normalizeV2Config(config, "file")
      : legacyDescriptorToConfig(config);

  const payload = {
    version: CONFIG_VERSION,
    selected: normalized.selected,
    customAgents: normalized.customAgents,
  };
  await persistInsightsConfigPayload(payload);

  return withConfigured({ ...payload, source: "file" });
}

async function persistInsightsConfigPayload(payload) {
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
}

function readEnvConfig(env) {
  try {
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
        args = [];
      }
    }

    const agent = {
      id: ENV_AGENT_ID,
      label: deriveLabel(null, command),
      command,
      args: resolveReadTimeArgs(command, args),
      timeoutMs: isCopilotDefaultInvocation(command, args)
        ? COPILOT_INSIGHTS_TIMEOUT_MS
        : DEFAULT_INSIGHTS_TIMEOUT_MS,
    };

    return withConfigured({
      version: CONFIG_VERSION,
      selected: ENV_SELECTED_ID,
      customAgents: [agent],
      source: "env",
    });
  } catch {
    return null;
  }
}

async function readFileConfig() {
  const filePath = getInsightsConfigFilePath();

  let raw;
  try {
    raw = await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      return emptyConfig("none");
    }
    throw error;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyConfig("none");
  }

  if (!parsed || typeof parsed !== "object") {
    return emptyConfig("none");
  }

  if (parsed.version === CONFIG_VERSION || Array.isArray(parsed.customAgents)) {
    const { config, dedupedBuiltInEquivalent } = normalizeV2ConfigWithMeta(parsed, "file");
    if (dedupedBuiltInEquivalent) {
      await persistInsightsConfigPayload({
        version: CONFIG_VERSION,
        selected: config.selected,
        customAgents: config.customAgents,
      });
    }
    return config;
  }

  return migrateV1Config(parsed);
}

async function readPersistentConfig() {
  const config = await readFileConfig();
  return config.source === "file" ? config : emptyConfig("file");
}

function normalizeV2Config(input, source) {
  return normalizeV2ConfigWithMeta(input, source).config;
}

function normalizeV2ConfigWithMeta(input, source) {
  const seen = new Set();
  const customAgents = [];
  const builtInEquivalentSelections = new Map();
  let dedupedBuiltInEquivalent = false;

  if (Array.isArray(input.customAgents)) {
    for (const item of input.customAgents) {
      const agent = normalizeCustomAgent(item);
      if (!agent) {
        continue;
      }

      const builtInId = getBuiltInEquivalentAgentId(agent.command);
      if (seen.has(agent.id)) {
        if (builtInId) {
          dedupedBuiltInEquivalent = true;
        }
        continue;
      }

      seen.add(agent.id);
      if (builtInId) {
        builtInEquivalentSelections.set(agent.id, builtInId);
        dedupedBuiltInEquivalent = true;
        continue;
      }
      customAgents.push(agent);
    }
  }

  const selected = normalizePersistedSelection(
    input.selected,
    customAgents,
    builtInEquivalentSelections,
  );

  return {
    config: withConfigured({
      version: CONFIG_VERSION,
      selected,
      customAgents,
      source,
    }),
    dedupedBuiltInEquivalent,
  };
}

function migrateV1Config(input) {
  const command = typeof input.command === "string" ? input.command.trim() : "";
  if (command === "") {
    return emptyConfig("none");
  }

  const builtInId = getBuiltInEquivalentAgentId(command);
  if (builtInId) {
    return withConfigured({
      version: CONFIG_VERSION,
      selected: builtInId,
      customAgents: [],
      source: "file",
    });
  }

  const args = Array.isArray(input.args)
    ? input.args.filter((item) => typeof item === "string")
    : [];
  const migratedArgs = resolveReadTimeArgs(command, args);
  const timeoutMs = isCopilotDefaultInvocation(command, args)
    ? COPILOT_INSIGHTS_TIMEOUT_MS
    : clampTimeout(input.timeoutMs);
  const label = deriveLabel(input.label, command);
  const id = deterministicCustomAgentId({ command, args: migratedArgs, timeoutMs, label });

  return withConfigured({
    version: CONFIG_VERSION,
    selected: `${CUSTOM_PREFIX}${id}`,
    customAgents: [{ id, label, command, args: migratedArgs, timeoutMs }],
    source: "file",
  });
}

function legacyDescriptorToConfig(input) {
  const validated = validateInsightsConfigInput(input);
  const builtInId = getBuiltInEquivalentAgentId(validated.command);
  if (builtInId) {
    return withConfigured({
      version: CONFIG_VERSION,
      selected: builtInId,
      customAgents: [],
      source: "file",
    });
  }

  const args = resolveReadTimeArgs(validated.command, validated.args);
  const timeoutMs = isCopilotDefaultInvocation(validated.command, validated.args)
    ? COPILOT_INSIGHTS_TIMEOUT_MS
    : validated.timeoutMs;
  const label = deriveLabel(validated.label, validated.command);
  const id = deterministicCustomAgentId({
    command: validated.command,
    args,
    timeoutMs,
    label,
  });

  return withConfigured({
    version: CONFIG_VERSION,
    selected: `${CUSTOM_PREFIX}${id}`,
    customAgents: [
      {
        id,
        label,
        command: validated.command,
        args,
        timeoutMs,
      },
    ],
    source: "file",
  });
}

function normalizeCustomAgent(item) {
  if (!item || typeof item !== "object") {
    return null;
  }

  const command = typeof item.command === "string" ? item.command.trim() : "";
  if (command === "") {
    return null;
  }

  const args = Array.isArray(item.args)
    ? item.args.filter((arg) => typeof arg === "string" && arg.length <= MAX_ARG_LENGTH)
    : [];
  const timeoutMs = clampTimeout(item.timeoutMs);
  const label = deriveLabel(item.label, command);
  const id = normalizeCustomId(item.id) || deterministicCustomAgentId({ command, args, timeoutMs, label });

  return { id, label, command, args, timeoutMs };
}

function normalizePersistedSelection(
  selected,
  customAgents,
  builtInEquivalentSelections = new Map(),
) {
  if (selected === null || selected === undefined || selected === "") {
    return null;
  }

  let normalized;
  try {
    normalized = normalizeSelectionId(selected);
  } catch {
    return null;
  }
  if (getBuiltInInsightsAgent(normalized)) {
    return normalized;
  }

  const customId = parseCustomSelection(normalized);
  const builtInId = customId ? builtInEquivalentSelections.get(customId) : null;
  if (builtInId) {
    return builtInId;
  }
  if (customId && customAgents.some((agent) => agent.id === customId)) {
    return `${CUSTOM_PREFIX}${customId}`;
  }

  return null;
}

function resolveCustomAgent(agent, deps) {
  const useCopilotResolver = isCopilotDefaultInvocation(agent.command, agent.args);

  if (useCopilotResolver) {
    const resolver =
      typeof deps.resolveCopilotInvocation === "function"
        ? deps.resolveCopilotInvocation
        : resolveCopilotInvocation;
    let invocation = null;
    try {
      invocation = resolver(deps);
    } catch {
      invocation = null;
    }

    return {
      id: `${CUSTOM_PREFIX}${agent.id}`,
      label: agent.label,
      command: invocation?.command || null,
      args: invocation?.args || [],
      timeoutMs: Math.max(agent.timeoutMs, COPILOT_INSIGHTS_TIMEOUT_MS),
      builtin: false,
      argvPrompt: true,
      fullPermissions: true,
      available: Boolean(invocation),
      unavailableReason: invocation ? null : "copilot_not_installed",
    };
  }

  return {
    id: `${CUSTOM_PREFIX}${agent.id}`,
    label: agent.label,
    command: agent.command,
    args: [...agent.args],
    timeoutMs: agent.timeoutMs,
    builtin: false,
    argvPrompt: hasPromptPlaceholder(agent.args),
    fullPermissions: false,
    available: true,
    unavailableReason: null,
  };
}

function toPublicBuiltInAgent(agent) {
  return withPublicModelOptions({
    id: agent.id,
    label: agent.label,
    builtin: true,
    argvPrompt: agent.argvPrompt,
    fullPermissions: agent.fullPermissions,
    available: Boolean(agent.available),
  }, agent);
}

function toPublicSelectedAgent(agent) {
  return withPublicModelOptions({
    id: agent.id,
    label: agent.label,
    builtin: Boolean(agent.builtin),
    argvPrompt: Boolean(agent.argvPrompt),
    fullPermissions: Boolean(agent.fullPermissions),
    available: Boolean(agent.available),
  }, agent);
}

function toPublicCustomAgent(agent) {
  return {
    id: `${CUSTOM_PREFIX}${agent.id}`,
    label: agent.label,
    command: agent.command,
    args: [...agent.args],
  };
}

function withPublicModelOptions(publicAgent, sourceAgent) {
  if (!Array.isArray(sourceAgent?.models) || sourceAgent.models.length === 0) {
    return publicAgent;
  }

  return {
    ...publicAgent,
    models: sourceAgent.models.map((model) => ({ id: model.id, label: model.label })),
    defaultModel: sourceAgent.defaultModel || sourceAgent.models[0]?.id || null,
  };
}

function normalizeSelectionId(id) {
  if (typeof id !== "string" || id.trim() === "") {
    throw badRequest("An agent id is required.");
  }
  const trimmed = id.trim();
  if (getBuiltInInsightsAgent(trimmed)) {
    return trimmed;
  }
  const customId = parseCustomSelection(trimmed);
  if (customId) {
    return `${CUSTOM_PREFIX}${customId}`;
  }
  throw badRequest("Unknown insights agent.");
}

function parseCustomSelection(id) {
  if (typeof id !== "string" || !id.startsWith(CUSTOM_PREFIX)) {
    return null;
  }
  return normalizeCustomId(id.slice(CUSTOM_PREFIX.length));
}

function normalizeCustomId(value) {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,79}$/.test(normalized) ? normalized : null;
}

function generateCustomAgentId(agent, existingIds) {
  const base = slugify(agent.label || path.basename(agent.command) || "agent");
  const unique = crypto.randomUUID
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 8)
    : crypto.randomBytes(4).toString("hex");
  let id = `${base}-${unique}`;
  let suffix = 2;

  while (existingIds.has(id)) {
    id = `${base}-${unique}-${suffix}`;
    suffix += 1;
  }

  return id;
}

function deterministicCustomAgentId(agent) {
  const base = slugify(agent.label || path.basename(agent.command) || "agent");
  const hash = crypto
    .createHash("sha256")
    .update(JSON.stringify(agent))
    .digest("hex")
    .slice(0, 8);
  return `${base}-${hash}`;
}

function slugify(value) {
  const slug = String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "agent";
}

function deriveLabel(label, command) {
  if (typeof label === "string" && label.trim() !== "") {
    return label.trim().slice(0, MAX_LABEL_LENGTH);
  }
  return path.basename(command) || command;
}

function resolveReadTimeArgs(command, args) {
  if (args.length > 0) {
    return args;
  }
  return isCopilotCommand(command) ? [...COPILOT_DEFAULT_ARGS] : args;
}

function isCopilotDefaultInvocation(command, args) {
  return isCopilotCommand(command) && (args.length === 0 || arraysEqual(args, COPILOT_DEFAULT_ARGS));
}

function isCopilotCommand(command) {
  return getBuiltInEquivalentAgentId(command) === "copilot";
}

function getBuiltInEquivalentAgentId(command) {
  const candidate = normalizeCommandBasename(command);
  return candidate && getBuiltInInsightsAgent(candidate) ? candidate : null;
}

function normalizeCommandBasename(command) {
  return (String(command || "").split(/[\\/]/).pop() || "")
    .trim()
    .replace(/\.(?:exe|cmd|ps1|bat)$/i, "")
    .toLowerCase();
}

function arraysEqual(left, right) {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

function hasPromptPlaceholder(args) {
  return Array.isArray(args) && args.some((arg) => typeof arg === "string" && arg.includes(PROMPT_ARG_PLACEHOLDER));
}

function clampTimeout(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.min(Math.max(Math.trunc(value), MIN_TIMEOUT_MS), MAX_TIMEOUT_MS);
  }
  return DEFAULT_INSIGHTS_TIMEOUT_MS;
}

function emptyConfig(source) {
  return withConfigured({
    version: CONFIG_VERSION,
    selected: null,
    customAgents: [],
    source,
  });
}

function withConfigured(config) {
  return {
    ...config,
    version: CONFIG_VERSION,
    configured: Boolean(config.selected),
  };
}

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}
