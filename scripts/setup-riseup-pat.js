#!/usr/bin/env node

const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const readline = require("readline");

const ENV_NAME = "RISEUP_PAT";
const START_MARKER = "# >>> budget-buddy RiseUp MCP";
const END_MARKER = "# <<< budget-buddy RiseUp MCP";

function ask(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function askSecret(question) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
    return ask(question);
  }

  return new Promise((resolve) => {
    let value = "";

    process.stdout.write(question);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding("utf8");

    function finish() {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.removeListener("data", onData);
      process.stdout.write("\n");
      resolve(value.trim());
    }

    function onData(chunk) {
      for (const char of chunk) {
        if (char === "\u0003") {
          process.stdout.write("\nSetup cancelled.\n");
          process.exit(130);
        }

        if (char === "\r" || char === "\n") {
          finish();
          return;
        }

        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
          continue;
        }

        value += char;
      }
    }

    process.stdin.on("data", onData);
  });
}

function shellQuote(value) {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function fishQuote(value) {
  return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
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

function writeManagedBlock(filePath, block) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  const existingContent = fs.existsSync(filePath)
    ? fs.readFileSync(filePath, "utf8")
    : "";

  fs.writeFileSync(filePath, replaceManagedBlock(existingContent, block), {
    mode: 0o600,
  });
}

function unique(values) {
  return [...new Set(values)];
}

function setupWindows(token) {
  const result = childProcess.spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `[Environment]::SetEnvironmentVariable('${ENV_NAME}', $env:RISEUP_PAT_VALUE, 'User')`,
    ],
    {
      env: { ...process.env, RISEUP_PAT_VALUE: token },
      encoding: "utf8",
      windowsHide: true,
    },
  );

  if (result.status !== 0) {
    throw new Error(result.stderr || "PowerShell failed to set the user environment variable.");
  }

  return {
    changed: [`Windows user environment variable ${ENV_NAME}`],
    nextStep: "Restart Copilot CLI and any terminals so they inherit the updated user environment.",
  };
}

function setupUnix(token) {
  const home = os.homedir();
  const shell = path.basename(process.env.SHELL || "");
  const targets = [];

  if (shell === "zsh") {
    targets.push(path.join(home, ".zshrc"));
  } else if (shell === "fish") {
    targets.push(path.join(home, ".config", "fish", "conf.d", "budget-buddy-riseup.fish"));
  } else {
    targets.push(path.join(home, ".profile"), path.join(home, ".bashrc"));
  }

  const changed = [];
  for (const target of unique(targets)) {
    const isFish = target.endsWith(".fish");
    const assignment = isFish
      ? `set -gx ${ENV_NAME} ${fishQuote(token)}`
      : `export ${ENV_NAME}=${shellQuote(token)}`;
    const block = `${START_MARKER}\n${assignment}\n${END_MARKER}`;

    writeManagedBlock(target, block);
    changed.push(target);
  }

  return {
    changed,
    nextStep: "Restart Copilot CLI and any terminals, or source the updated shell profile before starting Copilot CLI.",
  };
}

async function main() {
  console.log("RiseUp MCP token setup");
  console.log("This stores your token in your user environment/profile, not in this repository.");
  console.log("");

  const token = await askSecret("Paste your RiseUp Personal Access Token: ");
  if (!token) {
    throw new Error("No token provided.");
  }

  const confirm = await ask(
    `Store ${ENV_NAME} persistently for the current user on ${process.platform}? [y/N] `,
  );

  if (!/^y(es)?$/i.test(confirm)) {
    console.log("Setup cancelled.");
    return;
  }

  const result = process.platform === "win32" ? setupWindows(token) : setupUnix(token);

  console.log("");
  console.log(`${ENV_NAME} was configured for future sessions.`);
  console.log("Updated:");
  for (const item of result.changed) {
    console.log(`- ${item}`);
  }
  console.log("");
  console.log(result.nextStep);
}

main().catch((error) => {
  console.error(`Error: ${error.message}`);
  process.exit(1);
});
