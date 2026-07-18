// Safe child-process runner for the user-configured AI-insights agent.
//
// Security model (mirrors the discipline in src/riseupMcpClient.js, but with a
// DIFFERENT, tighter env allowlist):
//   - stdin-by-default: spawn(command, args, { shell: false }) and send the
//     prompt + financial data to the child's STDIN, not argv.
//   - explicit argv delivery: ONLY when an arg contains "{prompt}" (either
//     user-configured or supplied by a known-agent profile) do we substitute the
//     prompt into argv and skip writing it to stdin. This is necessary for CLIs
//     with no non-interactive stdin prompt mode, but argv may be visible in the
//     OS process table.
//   - env allowlist that EXCLUDES RISEUP_PAT and every other secret; the insights
//     agent must NOT receive the RiseUp token.
//   - bounded stdout: we stop reading and kill the child after MAX_STDOUT_BYTES.
//   - timeout + teardown: an AbortController-style timer kills the child on
//     timeoutMs and returns state "timeout".
//   - generic errors: spawn ENOENT / nonzero exit -> state "agent_error" with a
//     generic message; we never leak the command, args, prompt, or stdout to logs.

import { spawn } from "node:child_process";

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 600_000;
// ~1MB cap on agent stdout (aligns with parseInsightsResponse's cap).
const MAX_STDOUT_BYTES = 1_000_000;

const AGENT_ERROR_MESSAGE = "The insights agent could not complete the request.";
const TIMEOUT_MESSAGE = "The insights agent timed out before returning a result.";
const PROMPT_ARG_PLACEHOLDER = "{prompt}";

/**
 * Run the configured agent and collect bounded stdout. By default the prompt is
 * written to stdin. If any arg contains "{prompt}", the prompt is substituted
 * into argv instead and stdin is closed without the prompt.
 *
 * @param {{ command: string, args?: string[], timeoutMs?: number }} config
 * @param {string} prompt
 * @param {{ spawn?: Function, env?: NodeJS.ProcessEnv }} [deps]
 * @returns {Promise<{ state: "ok"|"agent_error"|"timeout", stdout?: string, message?: string }>}
 */
export function runInsightsAgent(config, prompt, deps = {}) {
  const spawnFn = typeof deps.spawn === "function" ? deps.spawn : spawn;
  const sourceEnv = deps.env || process.env;

  const command = typeof config?.command === "string" ? config.command.trim() : "";
  const args = Array.isArray(config?.args) ? config.args.filter((a) => typeof a === "string") : [];
  const promptArgDelivery = args.some((arg) => arg.includes(PROMPT_ARG_PLACEHOLDER));
  const resolvedArgs = promptArgDelivery
    ? args.map((arg) => arg.replaceAll(PROMPT_ARG_PLACEHOLDER, prompt))
    : args;
  const timeoutMs = clampTimeout(config?.timeoutMs);

  if (command === "") {
    return Promise.resolve({ state: "agent_error", message: AGENT_ERROR_MESSAGE });
  }

  let child;
  try {
    child = spawnFn(command, resolvedArgs, {
      shell: false,
      windowsHide: true,
      env: buildInsightsAgentEnv(sourceEnv),
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch {
    return Promise.resolve({ state: "agent_error", message: AGENT_ERROR_MESSAGE });
  }

  return new Promise((resolve) => {
    const chunks = [];
    let bytes = 0;
    let capped = false;
    let settled = false;
    let timedOut = false;
    let timer;

    const finish = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      resolve(result);
    };

    const killChild = () => {
      try {
        child.kill("SIGKILL");
      } catch {
        // The child may already be gone; nothing to clean up.
      }
    };

    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        killChild();
        finish({ state: "timeout", message: TIMEOUT_MESSAGE });
      }, timeoutMs);
    }

    child.on("error", () => {
      // Spawn failures (e.g. ENOENT) surface here; keep the message generic.
      finish({ state: "agent_error", message: AGENT_ERROR_MESSAGE });
    });

    if (child.stdout) {
      child.stdout.on("data", (chunk) => {
        if (capped) {
          return;
        }
        const remaining = MAX_STDOUT_BYTES - bytes;
        if (chunk.length >= remaining) {
          capped = true;
          chunks.push(chunk.subarray(0, Math.max(remaining, 0)));
          bytes = MAX_STDOUT_BYTES;
          killChild();
        } else {
          chunks.push(chunk);
          bytes += chunk.length;
        }
      });
      child.stdout.on("error", () => {});
    }

    if (child.stderr) {
      // Drain stderr so the child never blocks on a full pipe; never surface it.
      child.stderr.on("data", () => {});
      child.stderr.on("error", () => {});
    }

    child.on("close", (code) => {
      if (timedOut) {
        return; // Already settled by the timeout path.
      }
      const stdout = Buffer.concat(chunks).toString("utf8");
      if (capped || code === 0) {
        finish({ state: "ok", stdout });
      } else {
        finish({ state: "agent_error", message: AGENT_ERROR_MESSAGE });
      }
    });

    if (child.stdin) {
      // Ignore EPIPE if the child exits before consuming the whole prompt.
      child.stdin.on("error", () => {});
      if (!promptArgDelivery) {
        child.stdin.write(prompt, "utf8");
      }
      child.stdin.end();
    }
  });
}

/**
 * Build a MINIMAL env for the insights agent. Deliberately EXCLUDES RISEUP_PAT
 * (and npm_config_* / BUDGET_BUDDY_* / any other secret) — different from the
 * RiseUp MCP allowlist, because the insights agent must not receive the PAT.
 *
 * @param {NodeJS.ProcessEnv} [sourceEnv]
 * @returns {Record<string, string>}
 */
export function buildInsightsAgentEnv(sourceEnv = process.env) {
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
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
  ];
  const env = {};

  for (const name of allowedNames) {
    if (typeof sourceEnv[name] === "string") {
      env[name] = sourceEnv[name];
    }
  }

  return env;
}

function clampTimeout(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.min(value, MAX_TIMEOUT_MS);
  }
  return DEFAULT_TIMEOUT_MS;
}
