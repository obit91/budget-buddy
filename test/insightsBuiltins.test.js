import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { resolveCopilotInvocation } from "../src/insightsBuiltins.js";

test("resolveCopilotInvocation uses PATH-derived npm-loader.js on Windows", () => {
  const npmDir = "C:\\Users\\me\\AppData\\Roaming\\npm";
  const loader = path.win32.join(npmDir, "node_modules", "@github", "copilot", "npm-loader.js");
  const seen = [];
  const exists = (candidate) => {
    seen.push(candidate);
    return candidate === path.win32.join(npmDir, "copilot.cmd") || candidate === loader;
  };

  const invocation = resolveCopilotInvocation({
    platform: "win32",
    path: npmDir,
    exists,
    execPath: "C:\\Program Files\\nodejs\\node.exe",
    spawnSync: () => {
      throw new Error("npm fallback should not run");
    },
  });

  assert.deepEqual(invocation, {
    command: "C:\\Program Files\\nodejs\\node.exe",
    args: [loader, "--prompt", "{prompt}", "--allow-all-tools"],
  });
  assert.ok(seen.includes(path.win32.join(npmDir, "copilot.cmd")));
});

test("resolveCopilotInvocation falls back to npm root -g", () => {
  const npmRoot = "/opt/npm-global/lib/node_modules";
  const loader = path.posix.join(npmRoot, "@github", "copilot", "npm-loader.js");
  const exists = (candidate) => candidate === loader;
  const calls = [];

  const invocation = resolveCopilotInvocation({
    platform: "linux",
    path: "/usr/local/bin",
    exists,
    execPath: "/usr/bin/node",
    spawnSync: (command, args, options) => {
      calls.push({ command, args, options });
      return { status: 0, stdout: `${npmRoot}\n` };
    },
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, "npm");
  assert.deepEqual(calls[0].args, ["root", "-g"]);
  assert.equal(calls[0].options.shell, false);
  assert.deepEqual(invocation, {
    command: "/usr/bin/node",
    args: [loader, "--prompt", "{prompt}", "--allow-all-tools"],
  });
});

test("resolveCopilotInvocation uses direct Unix shim when launcher exists but loader is absent", () => {
  const binDir = "/usr/local/bin";
  const exists = (candidate) => candidate === path.posix.join(binDir, "copilot");

  const invocation = resolveCopilotInvocation({
    platform: "linux",
    path: binDir,
    exists,
    execPath: "/usr/bin/node",
    spawnSync: () => ({ status: 1, stdout: "" }),
  });

  assert.deepEqual(invocation, {
    command: "copilot",
    args: ["--prompt", "{prompt}", "--allow-all-tools"],
  });
});

test("resolveCopilotInvocation returns null when Copilot is unavailable", () => {
  const invocation = resolveCopilotInvocation({
    platform: "win32",
    path: "C:\\Windows\\System32",
    exists: () => false,
    execPath: "C:\\Program Files\\nodejs\\node.exe",
    spawnSync: () => ({ status: 1, stdout: "" }),
  });

  assert.equal(invocation, null);
});
