import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const COPILOT_ID = "copilot";
const CLAUDE_ID = "claude";
const COPILOT_TIMEOUT_MS = 120_000;
const CLAUDE_TIMEOUT_MS = 120_000;
const COPILOT_PROMPT_ARGS = ["--prompt", "{prompt}", "--allow-all-tools"];
const CLAUDE_PROMPT_ARGS = ["--print", "{prompt}"];
const CLAUDE_PACKAGE_SEGMENTS = ["@anthropic-ai", "claude-code"];
const NPM_ROOT_TIMEOUT_MS = 2_000;

export const COPILOT_ANALYST_AGENT = "budget-analyst";
export const COPILOT_DEFAULT_MODEL = "auto";
export const COPILOT_MODEL_OPTIONS = [
  { id: "auto", label: "Auto (Copilot picks)" },
  { id: "gpt-5-mini", label: "GPT-5 Mini — OpenAI, fast" },
  { id: "gpt-5.4", label: "GPT-5.4 — OpenAI, mid" },
  { id: "gpt-5.5", label: "GPT-5.5 — OpenAI, high-end" },
  { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash — Google, fast" },
  { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro — Google, high-end" },
  { id: "claude-haiku-4.5", label: "Claude Haiku 4.5 — Anthropic, fast" },
  { id: "claude-sonnet-4.5", label: "Claude Sonnet 4.5 — Anthropic, mid" },
  { id: "claude-opus-4.7", label: "Claude Opus 4.7 — Anthropic, high-end" },
];
export const CLAUDE_DEFAULT_MODEL = "auto";
export const CLAUDE_MODEL_OPTIONS = [
  { id: "auto", label: "Auto (Claude default)" },
  { id: "haiku", label: "Claude Haiku — Anthropic, fast" },
  { id: "sonnet", label: "Claude Sonnet — Anthropic, mid" },
  { id: "opus", label: "Claude Opus — Anthropic, high-end" },
];

export const BUILTIN_INSIGHTS_AGENTS = [
  {
    id: COPILOT_ID,
    label: "GitHub Copilot CLI",
    builtin: true,
    argvPrompt: true,
    fullPermissions: true,
    timeoutMs: COPILOT_TIMEOUT_MS,
    models: COPILOT_MODEL_OPTIONS,
    defaultModel: COPILOT_DEFAULT_MODEL,
  },
  {
    id: CLAUDE_ID,
    label: "Claude CLI",
    builtin: true,
    argvPrompt: true,
    fullPermissions: false,
    timeoutMs: CLAUDE_TIMEOUT_MS,
    models: CLAUDE_MODEL_OPTIONS,
    defaultModel: CLAUDE_DEFAULT_MODEL,
  },
];

export function getBuiltInInsightsAgents(deps = {}) {
  return BUILTIN_INSIGHTS_AGENTS.map((agent) => {
    const resolved = resolveBuiltInInsightsAgent(agent.id, deps);
    return {
      ...agent,
      available: Boolean(resolved?.available),
    };
  });
}

export function getBuiltInInsightsAgent(id) {
  return BUILTIN_INSIGHTS_AGENTS.find((agent) => agent.id === id) || null;
}

export function resolveBuiltInInsightsAgent(id, deps = {}) {
  const agent = getBuiltInInsightsAgent(id);
  if (!agent) {
    return null;
  }

  if (id === COPILOT_ID) {
    const resolver =
      typeof deps.resolveCopilotInvocation === "function"
        ? deps.resolveCopilotInvocation
        : resolveCopilotInvocation;
    const invocation = safeResolve(() => resolver(deps));

    return {
      ...agent,
      command: invocation?.command || null,
      args: invocation?.args || [],
      available: Boolean(invocation),
      unavailableReason: invocation ? null : "copilot_not_installed",
    };
  }

  if (id === CLAUDE_ID) {
    const resolver =
      typeof deps.resolveClaudeInvocation === "function"
        ? deps.resolveClaudeInvocation
        : resolveClaudeInvocation;
    const invocation = safeResolve(() => resolver(deps));

    return {
      ...agent,
      command: invocation?.command || null,
      args: invocation?.args || [],
      available: Boolean(invocation),
      unavailableReason: invocation ? null : "claude_not_installed",
    };
  }

  return { ...agent, command: null, args: [], available: false };
}

export function resolveClaudeInvocation(deps = {}) {
  const env = deps.env || process.env;
  const platform = deps.platform || process.platform;
  const exists = typeof deps.exists === "function" ? deps.exists : fs.existsSync;
  const readFile = typeof deps.readFile === "function" ? deps.readFile : fs.readFileSync;
  const execPath = typeof deps.execPath === "string" ? deps.execPath : process.execPath;
  const pathValue = getPathValue(env, deps.path);
  const pathTools = getPathTools(platform);

  const nativeLauncher = findLauncherOnPath(CLAUDE_ID, {
    platform,
    exists,
    pathValue,
    executableNames: platform === "win32" ? [`${CLAUDE_ID}.exe`] : [CLAUDE_ID],
  });

  if (nativeLauncher) {
    return {
      command: nativeLauncher,
      args: [...CLAUDE_PROMPT_ARGS],
    };
  }

  const launcher = findLauncherOnPath(CLAUDE_ID, {
    platform,
    exists,
    pathValue,
  });

  if (launcher) {
    const packageDir = pathTools.join(
      pathTools.dirname(launcher),
      "node_modules",
      ...CLAUDE_PACKAGE_SEGMENTS,
    );
    const invocation = resolveClaudePackageInvocation(packageDir, {
      exists,
      readFile,
      execPath,
      pathTools,
    });

    if (invocation) {
      return invocation;
    }
  }

  const npmRoot = resolveGlobalNpmRoot({
    env,
    platform,
    exists,
    execPath,
    pathValue,
    spawnSync: typeof deps.spawnSync === "function" ? deps.spawnSync : spawnSync,
  });

  if (npmRoot) {
    const packageDir = pathTools.join(npmRoot, ...CLAUDE_PACKAGE_SEGMENTS);
    const invocation = resolveClaudePackageInvocation(packageDir, {
      exists,
      readFile,
      execPath,
      pathTools,
    });

    if (invocation) {
      return invocation;
    }
  }

  return null;
}

function resolveClaudePackageInvocation(packageDir, { exists, readFile, execPath, pathTools }) {
  const entry = resolveClaudePackageEntry(packageDir, { exists, readFile, pathTools });

  if (!entry) {
    return null;
  }

  return {
    command: execPath,
    args: [entry, ...CLAUDE_PROMPT_ARGS],
  };
}

function resolveClaudePackageEntry(packageDir, { exists, readFile, pathTools }) {
  const packageJsonPath = pathTools.join(packageDir, "package.json");

  try {
    if (exists(packageJsonPath)) {
      const packageJson = JSON.parse(String(readFile(packageJsonPath, "utf8")));
      const bin = packageJson?.bin;
      const relativeBin =
        typeof bin === "string"
          ? bin
          : bin && typeof bin[CLAUDE_ID] === "string"
          ? bin[CLAUDE_ID]
          : null;

      if (relativeBin) {
        const candidate = pathTools.resolve(packageDir, relativeBin);
        if (exists(candidate)) {
          return candidate;
        }
      }
    }
  } catch {}

  const conventionalEntry = pathTools.join(packageDir, "cli.js");
  return exists(conventionalEntry) ? conventionalEntry : null;
}

export function resolveCopilotInvocation(deps = {}) {
  const env = deps.env || process.env;
  const platform = deps.platform || process.platform;
  const exists = typeof deps.exists === "function" ? deps.exists : fs.existsSync;
  const execPath = typeof deps.execPath === "string" ? deps.execPath : process.execPath;
  const pathValue = getPathValue(env, deps.path);
  const pathTools = getPathTools(platform);

  const launcher = findLauncherOnPath(COPILOT_ID, {
    platform,
    exists,
    pathValue,
  });

  if (launcher) {
    const loader = pathTools.join(
      pathTools.dirname(launcher),
      "node_modules",
      "@github",
      "copilot",
      "npm-loader.js",
    );

    if (exists(loader)) {
      return copilotNodeInvocation(execPath, loader);
    }
  }

  const npmRoot = resolveGlobalNpmRoot({
    env,
    platform,
    exists,
    execPath,
    pathValue,
    spawnSync: typeof deps.spawnSync === "function" ? deps.spawnSync : spawnSync,
  });

  if (npmRoot) {
    const loader = pathTools.join(npmRoot, "@github", "copilot", "npm-loader.js");
    if (exists(loader)) {
      return copilotNodeInvocation(execPath, loader);
    }
  }

  if (platform !== "win32" && launcher) {
    return { command: COPILOT_ID, args: [...COPILOT_PROMPT_ARGS] };
  }

  return null;
}

function copilotNodeInvocation(execPath, loader) {
  return {
    command: execPath,
    args: [loader, ...COPILOT_PROMPT_ARGS],
  };
}

function resolveGlobalNpmRoot({ env, platform, exists, execPath, pathValue, spawnSync: spawnSyncFn }) {
  const attempts = [];
  const npmCli = findNpmCliOnPath({ platform, exists, pathValue });

  if (npmCli) {
    attempts.push({ command: execPath, args: [npmCli, "root", "-g"] });
  }

  attempts.push({ command: "npm", args: ["root", "-g"] });

  for (const attempt of attempts) {
    const root = runNpmRootAttempt(attempt, env, spawnSyncFn);
    if (root) {
      return root;
    }
  }

  return null;
}

function runNpmRootAttempt(attempt, env, spawnSyncFn) {
  let result;
  try {
    result = spawnSyncFn(attempt.command, attempt.args, {
      shell: false,
      windowsHide: true,
      timeout: NPM_ROOT_TIMEOUT_MS,
      encoding: "utf8",
      env: buildResolverEnv(env),
    });
  } catch {
    return null;
  }

  if (!result || result.error || result.status !== 0) {
    return null;
  }

  const stdout = Buffer.isBuffer(result.stdout)
    ? result.stdout.toString("utf8")
    : String(result.stdout || "");
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  return lines.at(-1) || null;
}

function findNpmCliOnPath({ platform, exists, pathValue }) {
  const launcher = findLauncherOnPath("npm", { platform, exists, pathValue });
  if (!launcher) {
    return null;
  }

  const pathTools = getPathTools(platform);
  const npmCli = pathTools.join(
    pathTools.dirname(launcher),
    "node_modules",
    "npm",
    "bin",
    "npm-cli.js",
  );

  return exists(npmCli) ? npmCli : null;
}

function findLauncherOnPath(command, { platform, exists, pathValue, executableNames }) {
  const pathTools = getPathTools(platform);
  const launcherNames =
    Array.isArray(executableNames) && executableNames.length > 0
      ? executableNames
      : platform === "win32"
      ? [`${command}.cmd`, `${command}.ps1`, `${command}.exe`, command]
      : [command];

  for (const directory of splitPath(pathValue, platform)) {
    for (const executableName of launcherNames) {
      const candidate = pathTools.join(directory, executableName);
      if (exists(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

function splitPath(pathValue, platform) {
  if (typeof pathValue !== "string" || pathValue.trim() === "") {
    return [];
  }

  const delimiter = platform === "win32" ? ";" : ":";
  return pathValue
    .split(delimiter)
    .map((entry) => entry.trim().replace(/^"(.*)"$/, "$1"))
    .filter(Boolean);
}

function getPathValue(env, override) {
  if (typeof override === "string") {
    return override;
  }
  if (typeof env.PATH === "string") {
    return env.PATH;
  }
  if (typeof env.Path === "string") {
    return env.Path;
  }
  return "";
}

function getPathTools(platform) {
  return platform === "win32" ? path.win32 : path.posix;
}

function buildResolverEnv(sourceEnv = process.env) {
  const allowedNames = [
    "PATH",
    "Path",
    "PATHEXT",
    "SystemRoot",
    "WINDIR",
    "TEMP",
    "TMP",
    "HOME",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
  ];
  const env = {};

  for (const name of allowedNames) {
    if (typeof sourceEnv[name] === "string") {
      env[name] = sourceEnv[name];
    }
  }

  return env;
}

function safeResolve(fn) {
  try {
    return fn();
  } catch {
    return null;
  }
}
