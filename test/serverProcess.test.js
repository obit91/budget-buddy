import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  resolvePort,
  serverUrl,
  runtimePaths,
  readState,
  writeState,
  clearState,
  isProcessAlive,
  getStatus,
  startBackground,
  stopBackground,
  restartBackground,
} from "../src/serverProcess.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const binPath = path.join(repoRoot, "bin", "budget-buddy.js");

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "budget-buddy-proc-"));
}

function esrch() {
  const error = new Error("no such process");
  error.code = "ESRCH";
  return error;
}

function openSocket(open) {
  const socket = new EventEmitter();
  socket.destroy = () => {};
  queueMicrotask(() => socket.emit(open ? "connect" : "error", new Error("refused")));
  return socket;
}

test("resolvePort defaults to 3333 and honours a valid PORT", () => {
  assert.equal(resolvePort({}), 3333);
  assert.equal(resolvePort({ PORT: "4000" }), 4000);
  assert.equal(resolvePort({ PORT: "not-a-port" }), 3333);
  assert.equal(resolvePort({ PORT: "-5" }), 3333);
});

test("serverUrl builds a loopback URL", () => {
  assert.equal(serverUrl(3333), "http://127.0.0.1:3333");
});

test("state round-trips through write/read/clear", () => {
  const root = tempRoot();
  try {
    const { stateFile } = runtimePaths(root);
    assert.equal(readState(stateFile), null);

    writeState(stateFile, { pid: 4242, port: 3333, url: serverUrl(3333) });
    const state = readState(stateFile);
    assert.equal(state.pid, 4242);
    assert.equal(state.port, 3333);

    clearState(stateFile);
    assert.equal(readState(stateFile), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("readState returns null for corrupt or pid-less records", () => {
  const root = tempRoot();
  try {
    const { stateFile, dir } = runtimePaths(root);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(stateFile, "{ not json");
    assert.equal(readState(stateFile), null);

    fs.writeFileSync(stateFile, JSON.stringify({ port: 3333 }));
    assert.equal(readState(stateFile), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("isProcessAlive interprets signal results", () => {
  assert.equal(isProcessAlive(0), false);
  assert.equal(
    isProcessAlive(10, {
      kill: () => true,
    }),
    true,
  );
  assert.equal(
    isProcessAlive(10, {
      kill: () => {
        throw esrch();
      },
    }),
    false,
  );
  assert.equal(
    isProcessAlive(10, {
      kill: () => {
        const error = new Error("not permitted");
        error.code = "EPERM";
        throw error;
      },
    }),
    true,
  );
});

test("getStatus reports not-running, stale, and running states", () => {
  const root = tempRoot();
  try {
    const { stateFile } = runtimePaths(root);

    assert.deepEqual(getStatus(root), { running: false });

    writeState(stateFile, { pid: 777, port: 3333, url: serverUrl(3333) });

    const stale = getStatus(root, {
      kill: () => {
        throw esrch();
      },
    });
    assert.equal(stale.running, false);
    assert.equal(stale.stale, true);
    assert.equal(stale.pid, 777);

    const running = getStatus(root, { kill: () => true });
    assert.equal(running.running, true);
    assert.equal(running.pid, 777);
    assert.equal(running.url, serverUrl(3333));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("startBackground short-circuits when already running", async () => {
  const root = tempRoot();
  try {
    const { stateFile } = runtimePaths(root);
    writeState(stateFile, { pid: 999, port: 3333, url: serverUrl(3333) });

    let spawned = false;
    const result = await startBackground(root, {
      kill: () => true,
      spawn: () => {
        spawned = true;
        return { pid: 1, unref() {} };
      },
    });

    assert.equal(spawned, false);
    assert.equal(result.alreadyRunning, true);
    assert.equal(result.pid, 999);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("startBackground spawns, records state, and confirms readiness", async () => {
  const root = tempRoot();
  try {
    const { stateFile } = runtimePaths(root);
    let spawnArgs = null;

    const result = await startBackground(root, {
      env: { PORT: "3999" },
      kill: () => true,
      connect: () => openSocket(true),
      spawn: (cmd, args, options) => {
        spawnArgs = { cmd, args, options };
        return { pid: 54321, unref() {} };
      },
    });

    assert.equal(result.started, true);
    assert.equal(result.ready, true);
    assert.equal(result.pid, 54321);
    assert.equal(result.port, 3999);
    assert.ok(spawnArgs.options.detached, "child must be detached");
    assert.equal(spawnArgs.options.cwd, root);
    assert.match(spawnArgs.args[0], /server\.js$/);

    const state = readState(stateFile);
    assert.equal(state.pid, 54321);
    assert.equal(state.port, 3999);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("startBackground fails and clears state when the child exits early", async () => {
  const root = tempRoot();
  try {
    const { stateFile } = runtimePaths(root);

    await assert.rejects(
      () =>
        startBackground(root, {
          kill: () => {
            throw esrch();
          },
          connect: () => openSocket(false),
          spawn: () => ({ pid: 24680, unref() {} }),
        }),
      /exited before it started listening/,
    );

    assert.equal(readState(stateFile), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("stopBackground terminates a running server and clears state", async () => {
  const root = tempRoot();
  try {
    const { stateFile } = runtimePaths(root);
    writeState(stateFile, { pid: 31337, port: 3333, url: serverUrl(3333) });

    let killed = false;
    const signals = [];
    const result = await stopBackground(root, {
      kill: (pid, signal) => {
        signals.push(signal);
        if (signal === 0) {
          if (killed) {
            throw esrch();
          }
          return true;
        }
        killed = true;
        return true;
      },
    });

    assert.equal(result.stopped, true);
    assert.equal(result.pid, 31337);
    assert.ok(signals.includes("SIGTERM"));
    assert.equal(readState(stateFile), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("stopBackground reports not-running and clears stale records", async () => {
  const root = tempRoot();
  try {
    const { stateFile } = runtimePaths(root);

    const none = await stopBackground(root);
    assert.equal(none.stopped, false);
    assert.equal(none.reason, "not-running");

    writeState(stateFile, { pid: 4141, port: 3333, url: serverUrl(3333) });
    const stale = await stopBackground(root, {
      kill: () => {
        throw esrch();
      },
    });
    assert.equal(stale.stopped, false);
    assert.equal(stale.reason, "stale");
    assert.equal(readState(stateFile), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("restartBackground stops the old server then starts a new one", async () => {
  const root = tempRoot();
  try {
    const { stateFile } = runtimePaths(root);
    writeState(stateFile, { pid: 100, port: 3333, url: serverUrl(3333) });

    let terminated = false;
    const { stop, start } = await restartBackground(root, {
      env: {},
      connect: () => openSocket(true),
      spawn: () => ({ pid: 200, unref() {} }),
      kill: (pid, signal) => {
        if (signal === 0) {
          if (pid === 100 && terminated) {
            throw esrch();
          }
          return true;
        }
        if (pid === 100) {
          terminated = true;
        }
        return true;
      },
    });

    assert.equal(stop.stopped, true);
    assert.equal(stop.pid, 100);
    assert.equal(start.ready, true);
    assert.equal(start.pid, 200);
    assert.equal(readState(stateFile).pid, 200);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("CLI prints help and rejects unknown commands", () => {
  const help = spawnSync(process.execPath, [binPath, "help"], { encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: npx \. \[command\]/);
  assert.match(help.stdout, /start\s+Start the server in the background/);
  assert.match(help.stdout, /stop\s+Stop the background server/);

  const unknown = spawnSync(process.execPath, [binPath, "bogus"], { encoding: "utf8" });
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /Unknown command: bogus/);
});
