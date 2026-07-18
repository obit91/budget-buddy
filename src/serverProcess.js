import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const loopbackHost = "127.0.0.1";
const runtimeDirName = ".runtime";
const stateFileName = "server.json";
const logFileName = "server.log";

export function resolvePort(env = process.env) {
  const port = Number(env.PORT || 3333);
  return Number.isInteger(port) && port > 0 ? port : 3333;
}

export function serverUrl(port) {
  return `http://${loopbackHost}:${port}`;
}

export function runtimePaths(packageRoot) {
  const dir = path.join(packageRoot, runtimeDirName);
  return {
    dir,
    stateFile: path.join(dir, stateFileName),
    logFile: path.join(dir, logFileName),
  };
}

export function readState(stateFile, deps = {}) {
  const { readFileSync = fs.readFileSync } = deps;
  try {
    const raw = readFileSync(stateFile, "utf8");
    const state = JSON.parse(raw);
    if (state && typeof state.pid === "number") {
      return state;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeState(stateFile, state, deps = {}) {
  const { writeFileSync = fs.writeFileSync, mkdirSync = fs.mkdirSync } = deps;
  mkdirSync(path.dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`);
}

export function clearState(stateFile, deps = {}) {
  const { rmSync = fs.rmSync } = deps;
  try {
    rmSync(stateFile, { force: true });
  } catch {
    // Best effort: a missing or locked state file is not fatal for callers.
  }
}

export function isProcessAlive(pid, deps = {}) {
  const { kill = process.kill } = deps;
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }

  try {
    kill(pid, 0);
    return true;
  } catch (error) {
    // ESRCH => no such process. EPERM => process exists but is not ours to signal.
    return error?.code === "EPERM";
  }
}

export function getStatus(packageRoot, deps = {}) {
  const { stateFile } = runtimePaths(packageRoot);
  const state = readState(stateFile, deps);

  if (!state) {
    return { running: false };
  }

  if (!isProcessAlive(state.pid, deps)) {
    return { running: false, stale: true, pid: state.pid };
  }

  return {
    running: true,
    pid: state.pid,
    port: state.port,
    url: state.url || serverUrl(state.port),
    startedAt: state.startedAt || null,
  };
}

function checkPortOpen({ port, host, connect }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      try {
        socket.destroy();
      } catch {
        // ignore teardown errors
      }
      resolve(result);
    };

    const socket = connect({ port, host });
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

function delay(ms, deps = {}) {
  const { setTimeout: setTimeoutFn = setTimeout } = deps;
  return new Promise((resolve) => setTimeoutFn(resolve, ms));
}

export async function waitForServer({ pid, port, deps = {} }) {
  const {
    connect = net.connect,
    now = Date.now,
    timeoutMs = 15000,
    intervalMs = 200,
  } = deps;

  const start = now();

  for (;;) {
    if (!isProcessAlive(pid, deps)) {
      return { ready: false, reason: "exited" };
    }

    const open = await checkPortOpen({ port, host: loopbackHost, connect });
    if (open) {
      return { ready: true };
    }

    if (now() - start >= timeoutMs) {
      return { ready: false, reason: "timeout" };
    }

    await delay(intervalMs, deps);
  }
}

function tailLog(logFile, deps = {}) {
  const { readFileSync = fs.readFileSync } = deps;
  try {
    const contents = readFileSync(logFile, "utf8").trim();
    if (!contents) {
      return "";
    }
    return contents.split(/\r?\n/).slice(-12).join("\n");
  } catch {
    return "";
  }
}

export async function startBackground(packageRoot, deps = {}) {
  const {
    env = process.env,
    spawn: spawnFn = spawn,
    openSync = fs.openSync,
    closeSync = fs.closeSync,
    mkdirSync = fs.mkdirSync,
    execPath = process.execPath,
  } = deps;

  const existing = getStatus(packageRoot, deps);
  if (existing.running) {
    return { alreadyRunning: true, ...existing };
  }

  const { dir, stateFile, logFile } = runtimePaths(packageRoot);
  const port = resolvePort(env);
  const url = serverUrl(port);
  const serverEntry = path.join(packageRoot, "src", "server.js");

  mkdirSync(dir, { recursive: true });
  const logFd = openSync(logFile, "a");

  let child;
  try {
    child = spawnFn(execPath, [serverEntry], {
      cwd: packageRoot,
      env,
      detached: true,
      stdio: ["ignore", logFd, logFd],
    });
  } finally {
    closeSync(logFd);
  }

  const pid = child.pid;
  if (!pid) {
    clearState(stateFile, deps);
    throw new Error("Failed to spawn the Budget Buddy server process.");
  }

  const startedAt = new Date().toISOString();
  writeState(stateFile, { pid, port, url, startedAt }, deps);

  if (typeof child.unref === "function") {
    child.unref();
  }

  const result = await waitForServer({ pid, port, deps });
  if (!result.ready) {
    if (result.reason === "exited") {
      clearState(stateFile, deps);
      const logTail = tailLog(logFile, deps);
      const detail = logTail ? `\n${logTail}` : "";
      throw new Error(`Budget Buddy exited before it started listening.${detail}`);
    }

    // Timeout: the process is alive but slow. Leave state in place so the user
    // can still stop it, and report the recorded location.
    return { started: true, ready: false, pid, port, url, startedAt };
  }

  return { started: true, ready: true, pid, port, url, startedAt };
}

export async function stopBackground(packageRoot, deps = {}) {
  const { kill = process.kill } = deps;
  const { stateFile } = runtimePaths(packageRoot);
  const state = readState(stateFile, deps);

  if (!state) {
    return { stopped: false, reason: "not-running" };
  }

  const { pid, port } = state;

  if (!isProcessAlive(pid, deps)) {
    clearState(stateFile, deps);
    return { stopped: false, reason: "stale", pid };
  }

  try {
    kill(pid, "SIGTERM");
  } catch (error) {
    if (error?.code !== "ESRCH") {
      throw error;
    }
  }

  const gone = await waitForExit(pid, deps);
  if (!gone) {
    try {
      kill(pid, "SIGKILL");
    } catch {
      // If the escalation fails the process is likely already gone.
    }
    await waitForExit(pid, deps);
  }

  clearState(stateFile, deps);
  return { stopped: true, pid, port };
}

async function waitForExit(pid, deps = {}) {
  const { now = Date.now, timeoutMs = 5000, intervalMs = 100 } = deps;
  const start = now();

  for (;;) {
    if (!isProcessAlive(pid, deps)) {
      return true;
    }
    if (now() - start >= timeoutMs) {
      return false;
    }
    await delay(intervalMs, deps);
  }
}

export async function restartBackground(packageRoot, deps = {}) {
  const stop = await stopBackground(packageRoot, deps);
  const start = await startBackground(packageRoot, deps);
  return { stop, start };
}
