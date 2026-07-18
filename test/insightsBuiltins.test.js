import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  resolveBuiltInInsightsAgent,
  resolveClaudeInvocation,
  resolveCopilotInvocation,
} from "../src/insightsBuiltins.js";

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

test("resolveClaudeInvocation uses native claude.exe on Windows", () => {
  const binDir = "C:\\Users\\me\\AppData\\Roaming\\npm";
  const launcher = path.win32.join(binDir, "claude.exe");
  const seen = [];
  const exists = (candidate) => {
    seen.push(candidate);
    return candidate === launcher;
  };

  const invocation = resolveClaudeInvocation({
    platform: "win32",
    path: binDir,
    exists,
  });

  assert.deepEqual(invocation, {
    command: launcher,
    args: ["--print", "{prompt}"],
  });
  assert.deepEqual(seen, [path.win32.join(binDir, "claude.exe")]);
});

test("resolveClaudeInvocation uses npm node entrypoint for Windows claude.cmd shim", () => {
  const npmDir = "C:\\Users\\me\\AppData\\Roaming\\npm";
  const launcher = path.win32.join(npmDir, "claude.cmd");
  const packageDir = path.win32.join(npmDir, "node_modules", "@anthropic-ai", "claude-code");
  const packageJson = path.win32.join(packageDir, "package.json");
  const entry = path.win32.join(packageDir, "cli.js");

  const invocation = resolveClaudeInvocation({
    platform: "win32",
    path: npmDir,
    exists: (candidate) => [launcher, packageJson, entry].includes(candidate),
    readFile: (candidate) => {
      assert.equal(candidate, packageJson);
      return JSON.stringify({ bin: { claude: "cli.js" } });
    },
    execPath: "C:\\Program Files\\nodejs\\node.exe",
    spawnSync: () => {
      throw new Error("npm fallback should not run");
    },
  });

  assert.deepEqual(invocation, {
    command: "C:\\Program Files\\nodejs\\node.exe",
    args: [entry, "--print", "{prompt}"],
  });
  assert.notEqual(invocation.command, launcher);
});

test("resolveClaudeInvocation returns null for Windows claude.cmd shim without node entrypoint", () => {
  const npmDir = "C:\\Users\\me\\AppData\\Roaming\\npm";
  const launcher = path.win32.join(npmDir, "claude.cmd");

  const invocation = resolveClaudeInvocation({
    platform: "win32",
    path: npmDir,
    exists: (candidate) => candidate === launcher,
    readFile: () => {
      throw new Error("package.json should not be read when it does not exist");
    },
    execPath: "C:\\Program Files\\nodejs\\node.exe",
    spawnSync: () => ({ status: 1, stdout: "" }),
  });

  assert.equal(invocation, null);
});

test("resolveClaudeInvocation uses direct PATH launcher on Unix", () => {
  const binDir = "/usr/local/bin";
  const launcher = path.posix.join(binDir, "claude");

  const invocation = resolveClaudeInvocation({
    platform: "linux",
    path: binDir,
    exists: (candidate) => candidate === launcher,
  });

  assert.deepEqual(invocation, {
    command: launcher,
    args: ["--print", "{prompt}"],
  });
});

test("resolveClaudeInvocation returns null when Claude is unavailable", () => {
  const invocation = resolveClaudeInvocation({
    platform: "win32",
    path: "C:\\Windows\\System32",
    exists: () => false,
    spawnSync: () => ({ status: 1, stdout: "" }),
  });

  assert.equal(invocation, null);
});

test("resolveBuiltInInsightsAgent reports Claude availability from injected launcher lookup", () => {
  const binDir = "C:\\Users\\me\\AppData\\Roaming\\npm";
  const launcher = path.win32.join(binDir, "claude.exe");

  const available = resolveBuiltInInsightsAgent("claude", {
    platform: "win32",
    path: binDir,
    exists: (candidate) => candidate === launcher,
  });

  assert.equal(available.id, "claude");
  assert.equal(available.available, true);
  assert.equal(available.command, launcher);
  assert.deepEqual(available.args, ["--print", "{prompt}"]);
  assert.equal(available.unavailableReason, null);

  const unavailable = resolveBuiltInInsightsAgent("claude", {
    platform: "win32",
    path: binDir,
    exists: () => false,
    spawnSync: () => ({ status: 1, stdout: "" }),
  });

  assert.equal(unavailable.id, "claude");
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.command, null);
  assert.deepEqual(unavailable.args, []);
  assert.equal(unavailable.unavailableReason, "claude_not_installed");
});
