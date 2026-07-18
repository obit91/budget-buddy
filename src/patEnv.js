import childProcess from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The RiseUp token lives in the RISEUP_PAT environment variable, which is the
// single source of truth. We deliberately do NOT keep a separate cached copy on
// disk: a shadow copy can silently drift from the real environment variable, so
// a rotated token would keep failing with no obvious reason. The allowlisted MCP
// child inherits RISEUP_PAT from the process environment at spawn time.
export const PAT_ENV_NAME = "RISEUP_PAT";

const START_MARKER = "# >>> budget-buddy RiseUp MCP";
const END_MARKER = "# <<< budget-buddy RiseUp MCP";

// Applies the token to an environment object (defaults to the current process)
// so the running session can use it immediately, before any restart.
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

// Persists the token as the current user's RISEUP_PAT environment variable so
// future processes (and the MCP child) inherit it. On Windows this writes the
// user environment variable via PowerShell; on POSIX it writes a managed block
// to the appropriate shell profile. Dependencies are injectable for testing.
export function persistPatToUserEnv(token, options = {}) {
  const {
    platform = process.platform,
    spawnSync = childProcess.spawnSync,
    home = os.homedir(),
    shell = path.basename(process.env.SHELL || ""),
    fileSystem = fs,
  } = options;

  const value = typeof token === "string" ? token.trim() : "";
  if (value === "") {
    throw new Error("Cannot store an empty RiseUp token.");
  }

  return platform === "win32"
    ? persistWindows(value, spawnSync)
    : persistUnix(value, { home, shell, fileSystem });
}

function persistWindows(token, spawnSync) {
  // The token is passed through the child's environment, never interpolated into
  // the command string, so it can't be shell-injected or leak into a process list.
  const result = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `[Environment]::SetEnvironmentVariable('${PAT_ENV_NAME}', $env:RISEUP_PAT_VALUE, 'User')`,
    ],
    {
      env: { ...process.env, RISEUP_PAT_VALUE: token },
      encoding: "utf8",
      windowsHide: true,
    },
  );

  if (!result || result.status !== 0) {
    throw new Error(
      (result && result.stderr) || "PowerShell failed to set the user environment variable.",
    );
  }
}

function persistUnix(token, { home, shell, fileSystem }) {
  const targets = [];

  if (shell === "zsh") {
    targets.push(path.join(home, ".zshrc"));
  } else if (shell === "fish") {
    targets.push(path.join(home, ".config", "fish", "conf.d", "budget-buddy-riseup.fish"));
  } else {
    targets.push(path.join(home, ".profile"), path.join(home, ".bashrc"));
  }

  for (const target of unique(targets)) {
    const isFish = target.endsWith(".fish");
    const assignment = isFish
      ? `set -gx ${PAT_ENV_NAME} ${fishQuote(token)}`
      : `export ${PAT_ENV_NAME}=${shellQuote(token)}`;
    const block = `${START_MARKER}\n${assignment}\n${END_MARKER}`;

    writeManagedBlock(target, block, fileSystem);
  }
}

function writeManagedBlock(filePath, block, fileSystem) {
  fileSystem.mkdirSync(path.dirname(filePath), { recursive: true });

  const existingContent = fileSystem.existsSync(filePath)
    ? fileSystem.readFileSync(filePath, "utf8")
    : "";

  fileSystem.writeFileSync(filePath, replaceManagedBlock(existingContent, block), {
    mode: 0o600,
  });
}

function replaceManagedBlock(existingContent, block) {
  const pattern = new RegExp(
    `${escapeRegex(START_MARKER)}[\\s\\S]*?${escapeRegex(END_MARKER)}\\r?\\n?`,
    "m",
  );

  const normalizedBlock = `${block}\n`;
  if (pattern.test(existingContent)) {
    return existingContent.replace(pattern, normalizedBlock);
  }

  const separator = existingContent.endsWith("\n") || existingContent.length === 0 ? "" : "\n";
  return `${existingContent}${separator}\n${normalizedBlock}`;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function shellQuote(value) {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function fishQuote(value) {
  return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

function unique(values) {
  return [...new Set(values)];
}
