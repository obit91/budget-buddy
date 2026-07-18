import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {
  getInsightsConfig,
  getInsightsConfigFilePath,
  validateInsightsConfigInput,
  writeInsightsConfig,
} from "../src/insightsConfig.js";

const COPILOT_DEFAULT_ARGS = ["--prompt", "{prompt}", "--allow-all-tools"];

function useTempCacheDir(t) {
  const originalCacheDir = process.env.BUDGET_BUDDY_CACHE_DIR;
  const tempDir = path.join(
    process.cwd(),
    `.tmp-insightsconfig-test-${process.pid}-${Math.random().toString(36).slice(2)}`,
  );
  process.env.BUDGET_BUDDY_CACHE_DIR = tempDir;

  t.after(async () => {
    if (originalCacheDir === undefined) {
      delete process.env.BUDGET_BUDDY_CACHE_DIR;
    } else {
      process.env.BUDGET_BUDDY_CACHE_DIR = originalCacheDir;
    }
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  return tempDir;
}

test("insights config defaults to unconfigured with no file or env", async (t) => {
  useTempCacheDir(t);

  const config = await getInsightsConfig({});
  assert.equal(config.configured, false);
  assert.equal(config.source, "none");
  assert.equal(config.command, null);
  assert.deepEqual(config.args, []);
  assert.equal(config.timeoutMs, 60000);
  assert.equal(config.label, null);
});

test("insights config store round-trips atomically under BUDGET_BUDDY_CACHE_DIR", async (t) => {
  const tempDir = useTempCacheDir(t);

  assert.equal(getInsightsConfigFilePath(), path.join(tempDir, "insights-agent.json"));

  const saved = await writeInsightsConfig({
    command: "claude",
    args: ["-p", "--output-format", "text"],
    timeoutMs: 45000,
    label: "Claude Code",
  });
  assert.equal(saved.label, "Claude Code");

  const config = await getInsightsConfig({});
  assert.equal(config.configured, true);
  assert.equal(config.source, "file");
  assert.equal(config.command, "claude");
  assert.deepEqual(config.args, ["-p", "--output-format", "text"]);
  assert.equal(config.timeoutMs, 45000);
  assert.equal(config.label, "Claude Code");

  const raw = JSON.parse(await fs.readFile(getInsightsConfigFilePath(), "utf8"));
  assert.equal(raw.command, "claude");
  assert.equal(raw.label, "Claude Code");
});

test("insights config derives a label from the command when omitted", async (t) => {
  useTempCacheDir(t);

  await writeInsightsConfig({ command: "/usr/local/bin/llm", args: [] });
  const config = await getInsightsConfig({});
  assert.equal(config.label, "llm");
});

test("insights config applies copilot argv defaults at read time when no args were stored", async (t) => {
  useTempCacheDir(t);

  for (const command of ["copilot", "copilot.exe", "copilot.cmd"]) {
    await writeInsightsConfig({ command, args: [] });

    const config = await getInsightsConfig({});
    assert.equal(config.configured, true);
    assert.equal(config.source, "file");
    assert.equal(config.command, command);
    assert.deepEqual(config.args, COPILOT_DEFAULT_ARGS);

    const raw = JSON.parse(await fs.readFile(getInsightsConfigFilePath(), "utf8"));
    assert.equal(raw.command, command);
    assert.deepEqual(raw.args, []);
  }
});

test("env insights config applies copilot argv defaults when no args were supplied", async (t) => {
  useTempCacheDir(t);

  const config = await getInsightsConfig({
    BUDGET_BUDDY_INSIGHTS_CMD: "copilot",
  });
  assert.equal(config.configured, true);
  assert.equal(config.source, "env");
  assert.equal(config.command, "copilot");
  assert.deepEqual(config.args, COPILOT_DEFAULT_ARGS);
});

test("insights config does not override user-supplied args for known agents", async (t) => {
  useTempCacheDir(t);

  await writeInsightsConfig({ command: "copilot", args: ["--custom", "{prompt}"] });
  const fileConfig = await getInsightsConfig({});
  assert.deepEqual(fileConfig.args, ["--custom", "{prompt}"]);

  const envConfig = await getInsightsConfig({
    BUDGET_BUDDY_INSIGHTS_CMD: "copilot",
    BUDGET_BUDDY_INSIGHTS_ARGS: '["--custom","{prompt}"]',
  });
  assert.deepEqual(envConfig.args, ["--custom", "{prompt}"]);
});

test("insights config leaves unknown no-args commands arg-less", async (t) => {
  useTempCacheDir(t);

  await writeInsightsConfig({ command: "unknown-agent", args: [] });
  const fileConfig = await getInsightsConfig({});
  assert.deepEqual(fileConfig.args, []);

  const envConfig = await getInsightsConfig({
    BUDGET_BUDDY_INSIGHTS_CMD: "unknown-agent",
  });
  assert.deepEqual(envConfig.args, []);
});

test("insights config strict permissions where the platform supports them", async (t) => {
  useTempCacheDir(t);
  await writeInsightsConfig({ command: "claude", args: [] });

  if (process.platform === "win32") {
    t.skip("POSIX permission bits are not enforced on Windows");
    return;
  }

  const fileStat = await fs.stat(getInsightsConfigFilePath());
  const dirStat = await fs.stat(path.dirname(getInsightsConfigFilePath()));
  assert.equal(fileStat.mode & 0o777, 0o600);
  assert.equal(dirStat.mode & 0o777, 0o700);
});

test("env overrides win over the on-disk file and report source env", async (t) => {
  useTempCacheDir(t);
  await writeInsightsConfig({ command: "claude", args: ["-p"], label: "Claude Code" });

  const config = await getInsightsConfig({
    BUDGET_BUDDY_INSIGHTS_CMD: "ollama",
    BUDGET_BUDDY_INSIGHTS_ARGS: '["run","llama3"]',
  });
  assert.equal(config.configured, true);
  assert.equal(config.source, "env");
  assert.equal(config.command, "ollama");
  assert.deepEqual(config.args, ["run", "llama3"]);
  assert.equal(config.label, "ollama");
});

test("env override tolerates malformed args JSON by using no args", async (t) => {
  useTempCacheDir(t);

  const config = await getInsightsConfig({
    BUDGET_BUDDY_INSIGHTS_CMD: "codex",
    BUDGET_BUDDY_INSIGHTS_ARGS: "not-json",
  });
  assert.equal(config.configured, true);
  assert.equal(config.source, "env");
  assert.equal(config.command, "codex");
  assert.deepEqual(config.args, []);
});

test("a corrupt config file is treated as unconfigured", async (t) => {
  const tempDir = useTempCacheDir(t);
  await fs.mkdir(tempDir, { recursive: true });
  await fs.writeFile(getInsightsConfigFilePath(), "{ not valid json", "utf8");

  const config = await getInsightsConfig({});
  assert.equal(config.configured, false);
  assert.equal(config.source, "none");
});

test("validateInsightsConfigInput accepts a well-formed body", () => {
  const validated = validateInsightsConfigInput({
    command: "  claude  ",
    args: ["-p", "--output-format", "text"],
    timeoutMs: 30000,
    label: "  Claude Code  ",
  });
  assert.deepEqual(validated, {
    command: "claude",
    args: ["-p", "--output-format", "text"],
    timeoutMs: 30000,
    label: "Claude Code",
  });
});

test("validateInsightsConfigInput fills defaults for optional fields", () => {
  const validated = validateInsightsConfigInput({ command: "llm" });
  assert.deepEqual(validated, {
    command: "llm",
    args: [],
    timeoutMs: 60000,
    label: null,
  });
});

test("validateInsightsConfigInput rejects invalid input with 400", () => {
  const cases = [
    {},
    { command: "" },
    { command: "   " },
    { command: 123 },
    { command: "ok", args: "not-array" },
    { command: "ok", args: [1, 2] },
    { command: "ok", args: ["fine", 5] },
    { command: "ok", timeoutMs: 0 },
    { command: "ok", timeoutMs: -100 },
    { command: "ok", timeoutMs: 1.5 },
    { command: "ok", timeoutMs: 999 },
    { command: "ok", timeoutMs: 10_000_000 },
    { command: "ok", timeoutMs: "60000" },
    { command: "ok", label: 42 },
  ];

  for (const body of cases) {
    assert.throws(
      () => validateInsightsConfigInput(body),
      (error) => error.statusCode === 400,
      `expected 400 for ${JSON.stringify(body)}`,
    );
  }
});
