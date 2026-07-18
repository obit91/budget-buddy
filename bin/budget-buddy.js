#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  getStatus,
  startBackground,
  stopBackground,
  restartBackground,
} from "../src/serverProcess.js";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packageJsonPath = path.join(packageRoot, "package.json");

function readPackageJson() {
  return JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
}

function dependencyPath(dependencyName) {
  return path.join(packageRoot, "node_modules", ...dependencyName.split("/"));
}

function missingDependencies(packageJson) {
  const dependencies = Object.keys(packageJson.dependencies || {});
  if (dependencies.length === 0) {
    return [];
  }

  if (!fs.existsSync(path.join(packageRoot, "node_modules"))) {
    return dependencies;
  }

  return dependencies.filter((dependencyName) => !fs.existsSync(dependencyPath(dependencyName)));
}

function installDependencies(missing) {
  const useCi = fs.existsSync(path.join(packageRoot, "package-lock.json"));
  const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
  const args = [useCi ? "ci" : "install"];

  console.log(
    `[Budget Buddy] Missing dependencies (${missing.join(", ")}). Running npm ${args[0]}...`,
  );

  const result = spawnSync(npmCommand, args, {
    cwd: packageRoot,
    env: process.env,
    stdio: "inherit",
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function ensureDependencies() {
  let packageJson = readPackageJson();
  let missing = missingDependencies(packageJson);

  if (missing.length > 0) {
    installDependencies(missing);
    packageJson = readPackageJson();
    missing = missingDependencies(packageJson);
  }

  if (missing.length > 0) {
    throw new Error(`Dependencies are still missing after install: ${missing.join(", ")}`);
  }
}

async function runForeground() {
  ensureDependencies();
  process.chdir(packageRoot);

  const serverModuleUrl = pathToFileURL(path.join(packageRoot, "src", "server.js")).href;
  const { startServer } = await import(serverModuleUrl);
  await startServer();
}

function runDev() {
  ensureDependencies();
  const devScript = path.join(packageRoot, "scripts", "dev.js");
  const result = spawnSync(process.execPath, ["--watch", devScript], {
    cwd: packageRoot,
    env: process.env,
    stdio: "inherit",
  });

  if (result.error) {
    throw result.error;
  }

  process.exitCode = result.status ?? 0;
}

async function runStart() {
  ensureDependencies();
  const result = await startBackground(packageRoot);

  if (result.alreadyRunning) {
    console.log(
      `[Budget Buddy] Already running (pid ${result.pid}) at ${result.url}. Use "restart" to reload it.`,
    );
    return;
  }

  if (result.ready) {
    console.log(`[Budget Buddy] Started in the background (pid ${result.pid}) at ${result.url}.`);
    console.log(`[Budget Buddy] Stop it any time with: npx . stop`);
    return;
  }

  console.log(
    `[Budget Buddy] Started (pid ${result.pid}) but it is not answering on ${result.url} yet.`,
  );
  console.log(`[Budget Buddy] Check .runtime/server.log, or run: npx . status`);
}

async function runStop() {
  const result = await stopBackground(packageRoot);

  if (result.stopped) {
    console.log(`[Budget Buddy] Stopped the background server (pid ${result.pid}).`);
    return;
  }

  if (result.reason === "stale") {
    console.log(
      `[Budget Buddy] No running server found. Cleared a stale record (pid ${result.pid}).`,
    );
    return;
  }

  console.log("[Budget Buddy] No background server is running.");
}

async function runRestart() {
  ensureDependencies();
  const { stop, start } = await restartBackground(packageRoot);

  if (stop.stopped) {
    console.log(`[Budget Buddy] Stopped the previous server (pid ${stop.pid}).`);
  } else {
    console.log("[Budget Buddy] No previous server was running.");
  }

  if (start.ready) {
    console.log(`[Budget Buddy] Restarted in the background (pid ${start.pid}) at ${start.url}.`);
    return;
  }

  console.log(
    `[Budget Buddy] Restarted (pid ${start.pid}) but it is not answering on ${start.url} yet.`,
  );
  console.log(`[Budget Buddy] Check .runtime/server.log, or run: npx . status`);
}

function runStatus() {
  const status = getStatus(packageRoot);

  if (status.running) {
    console.log(`[Budget Buddy] Running (pid ${status.pid}) at ${status.url}.`);
    if (status.startedAt) {
      console.log(`[Budget Buddy] Started at ${status.startedAt}.`);
    }
    return;
  }

  if (status.stale) {
    console.log(`[Budget Buddy] Not running (found a stale record for pid ${status.pid}).`);
    return;
  }

  console.log("[Budget Buddy] Not running.");
}

function printHelp() {
  console.log(
    [
      "Budget Buddy — local RiseUp cash-flow dashboard",
      "",
      "Usage: npx . [command]",
      "",
      "Commands:",
      "  (none)     Start the server in the foreground (Ctrl+C to stop).",
      "  start      Start the server in the background and return to the prompt.",
      "  stop       Stop the background server.",
      "  restart    Restart the background server (alias: reload).",
      "  dev        Run in the foreground with hot reload and live reload.",
      "  status     Show whether the background server is running.",
      "  help       Show this help.",
    ].join("\n"),
  );
}

const handlers = {
  "": runForeground,
  start: runStart,
  stop: runStop,
  restart: runRestart,
  reload: runRestart,
  dev: runDev,
  status: runStatus,
  help: printHelp,
  "--help": printHelp,
  "-h": printHelp,
};

async function main() {
  const command = (process.argv[2] || "").toLowerCase();
  const handler = handlers[command];

  if (!handler) {
    console.error(`[Budget Buddy] Unknown command: ${command}`);
    printHelp();
    process.exitCode = 1;
    return;
  }

  await handler();
}

main().catch((error) => {
  console.error(`[Budget Buddy] ${error.message}`);
  process.exitCode = 1;
});
