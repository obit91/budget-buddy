import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyPatToEnv, persistPatToUserEnv, PAT_ENV_NAME } from "../src/patEnv.js";

test("applyPatToEnv sets the trimmed token and rejects blanks", () => {
  const env = {};
  assert.equal(applyPatToEnv("  token-value  ", env), true);
  assert.equal(env[PAT_ENV_NAME], "token-value");

  assert.equal(applyPatToEnv("   ", env), false);
  assert.equal(applyPatToEnv(undefined, env), false);
  assert.equal(env[PAT_ENV_NAME], "token-value");
});

test("persistPatToUserEnv rejects empty or whitespace-only tokens", () => {
  assert.throws(() => persistPatToUserEnv("   "), /empty RiseUp token/);
  assert.throws(() => persistPatToUserEnv(""), /empty RiseUp token/);
  assert.throws(() => persistPatToUserEnv(undefined), /empty RiseUp token/);
});

test("persistPatToUserEnv sets the Windows user env var without interpolating the token", () => {
  const calls = [];
  const spawnSync = (command, args, options) => {
    calls.push({ command, args, options });
    return { status: 0, stderr: "" };
  };

  const result = persistPatToUserEnv("riseup_pat_secret", { platform: "win32", spawnSync });

  assert.equal(result, undefined);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, "powershell.exe");
  // The token must travel through the child env, never the command string.
  assert.equal(calls[0].args.join(" ").includes("riseup_pat_secret"), false);
  assert.equal(calls[0].options.env.RISEUP_PAT_VALUE, "riseup_pat_secret");
});

test("persistPatToUserEnv throws when PowerShell reports a failure", () => {
  const spawnSync = () => ({ status: 1, stderr: "access denied" });
  assert.throws(
    () => persistPatToUserEnv("token", { platform: "win32", spawnSync }),
    /access denied/,
  );
});

test("persistPatToUserEnv writes a managed export block to the bash profile", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "bb-patenv-"));
  try {
    const result = persistPatToUserEnv("riseup_pat_secret", {
      platform: "linux",
      home,
      shell: "bash",
    });

    const profile = fs.readFileSync(path.join(home, ".profile"), "utf8");
    assert.equal(result, undefined);
    assert.match(profile, /# >>> budget-buddy RiseUp MCP/);
    assert.match(profile, /export RISEUP_PAT='riseup_pat_secret'/);
    assert.match(profile, /# <<< budget-buddy RiseUp MCP/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("persistPatToUserEnv replaces an existing managed block instead of duplicating it", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "bb-patenv-"));
  try {
    persistPatToUserEnv("first-token", { platform: "linux", home, shell: "zsh" });
    persistPatToUserEnv("second-token", { platform: "linux", home, shell: "zsh" });

    const rc = fs.readFileSync(path.join(home, ".zshrc"), "utf8");
    const occurrences = rc.split("# >>> budget-buddy RiseUp MCP").length - 1;
    assert.equal(occurrences, 1);
    assert.match(rc, /second-token/);
    assert.equal(rc.includes("first-token"), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
