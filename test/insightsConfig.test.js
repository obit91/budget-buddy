import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {
  addCustomInsightsAgent,
  getInsightsConfig,
  getInsightsConfigFilePath,
  getInsightsConfigSnapshot,
  getSelectedInsightsAgent,
  removeCustomInsightsAgent,
  selectInsightsAgent,
  validateInsightsConfigInput,
  writeInsightsConfig,
} from "../src/insightsConfig.js";
import {
  CLAUDE_DEFAULT_MODEL,
  CLAUDE_MODEL_OPTIONS,
  COPILOT_DEFAULT_MODEL,
  COPILOT_MODEL_OPTIONS,
} from "../src/insightsBuiltins.js";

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

test("insights config defaults to no selection and exposes built-in availability", async (t) => {
  useTempCacheDir(t);

  const config = await getInsightsConfig({});
  assert.equal(config.version, 2);
  assert.equal(config.configured, false);
  assert.equal(config.source, "none");
  assert.equal(config.selected, null);
  assert.deepEqual(config.customAgents, []);

  const snapshot = await getInsightsConfigSnapshot(
    {},
    { resolveCopilotInvocation: () => null, resolveClaudeInvocation: () => null },
  );
  assert.equal(snapshot.configured, false);
  assert.equal(snapshot.selected, null);
  assert.deepEqual(snapshot.customAgents, []);
  assert.deepEqual(snapshot.builtins, [
    {
      id: "copilot",
      label: "GitHub Copilot CLI",
      builtin: true,
      argvPrompt: true,
      fullPermissions: true,
      available: false,
      models: COPILOT_MODEL_OPTIONS,
      defaultModel: COPILOT_DEFAULT_MODEL,
    },
    {
      id: "claude",
      label: "Claude CLI",
      builtin: true,
      argvPrompt: true,
      fullPermissions: false,
      available: false,
      models: CLAUDE_MODEL_OPTIONS,
      defaultModel: CLAUDE_DEFAULT_MODEL,
    },
  ]);
});

test("custom agents can be added, auto-selected, resolved, and persisted as v2", async (t) => {
  const tempDir = useTempCacheDir(t);
  assert.equal(getInsightsConfigFilePath(), path.join(tempDir, "insights-agent.json"));

  const added = await addCustomInsightsAgent({
    command: "anthropic-cli",
    args: ["-p", "--output-format", "text"],
    timeoutMs: 45000,
    label: "Anthropic CLI",
  });

  assert.match(added.id, /^custom:anthropic-cli-[a-f0-9]{8}/);
  assert.equal(added.label, "Anthropic CLI");
  assert.equal(added.command, "anthropic-cli");

  const config = await getInsightsConfig({});
  assert.equal(config.configured, true);
  assert.equal(config.source, "file");
  assert.equal(config.selected, added.id);
  assert.equal(config.customAgents.length, 1);
  assert.equal(config.customAgents[0].id, added.id.slice("custom:".length));
  assert.deepEqual(config.customAgents[0].args, ["-p", "--output-format", "text"]);
  assert.equal(config.customAgents[0].timeoutMs, 45000);

  const selected = await getSelectedInsightsAgent({});
  assert.equal(selected.id, added.id);
  assert.equal(selected.label, "Anthropic CLI");
  assert.equal(selected.command, "anthropic-cli");
  assert.deepEqual(selected.args, ["-p", "--output-format", "text"]);
  assert.equal(selected.timeoutMs, 45000);
  assert.equal(selected.builtin, false);
  assert.equal(selected.argvPrompt, false);
  assert.equal(selected.available, true);

  const raw = JSON.parse(await fs.readFile(getInsightsConfigFilePath(), "utf8"));
  assert.equal(raw.version, 2);
  assert.equal(raw.selected, added.id);
  assert.equal(raw.customAgents[0].command, "anthropic-cli");
  assert.equal(raw.customAgents[0].label, "Anthropic CLI");
});

test("custom agent labels are derived from the command when omitted", async (t) => {
  useTempCacheDir(t);

  const added = await addCustomInsightsAgent({ command: "/usr/local/bin/llm", args: [] });
  assert.equal(added.label, "llm");
});

test("selecting the Copilot built-in resolves availability via injected resolver", async (t) => {
  useTempCacheDir(t);
  await selectInsightsAgent("copilot");

  const available = await getSelectedInsightsAgent(
    {},
    {
      resolveCopilotInvocation: () => ({
        command: process.execPath,
        args: ["loader.js", "--prompt", "{prompt}", "--allow-all-tools"],
      }),
    },
  );
  assert.equal(available.id, "copilot");
  assert.equal(available.label, "GitHub Copilot CLI");
  assert.equal(available.builtin, true);
  assert.equal(available.argvPrompt, true);
  assert.equal(available.fullPermissions, true);
  assert.equal(available.available, true);
  assert.equal(available.command, process.execPath);
  assert.equal(available.timeoutMs, 120000);

  const unavailable = await getSelectedInsightsAgent(
    {},
    { resolveCopilotInvocation: () => null },
  );
  assert.equal(unavailable.id, "copilot");
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.command, null);
  assert.equal(unavailable.unavailableReason, "copilot_not_installed");

  const snapshot = await getInsightsConfigSnapshot(
    {},
    { resolveCopilotInvocation: () => null, resolveClaudeInvocation: () => null },
  );
  assert.equal(snapshot.configured, false);
  assert.equal(snapshot.selected.id, "copilot");
  assert.equal(snapshot.selected.available, false);
  assert.deepEqual(snapshot.selected.models, COPILOT_MODEL_OPTIONS);
  assert.equal(snapshot.selected.defaultModel, COPILOT_DEFAULT_MODEL);
});

test("config snapshot exposes built-in model options but not custom agent models", async (t) => {
  useTempCacheDir(t);
  const added = await addCustomInsightsAgent({
    command: "anthropic-cli",
    args: ["-p"],
    label: "Anthropic CLI",
  });

  const snapshot = await getInsightsConfigSnapshot(
    {},
    {
      resolveCopilotInvocation: () => ({
        command: "node",
        args: ["loader.js", "--prompt", "{prompt}", "--allow-all-tools"],
      }),
      resolveClaudeInvocation: () => ({
        command: "claude.exe",
        args: ["--print", "{prompt}"],
      }),
    },
  );
  const copilot = snapshot.builtins.find((agent) => agent.id === "copilot");
  const claude = snapshot.builtins.find((agent) => agent.id === "claude");

  assert.deepEqual(
    copilot.models.map((model) => model.id),
    COPILOT_MODEL_OPTIONS.map((model) => model.id),
  );
  assert.equal(copilot.defaultModel, "auto");
  assert.equal(copilot.defaultModel, COPILOT_DEFAULT_MODEL);
  assert.deepEqual(
    claude.models.map((model) => model.id),
    CLAUDE_MODEL_OPTIONS.map((model) => model.id),
  );
  assert.equal(claude.defaultModel, "auto");
  assert.equal(claude.defaultModel, CLAUDE_DEFAULT_MODEL);
  assert.equal(snapshot.selected.id, added.id);
  assert.equal("models" in snapshot.selected, false);
  assert.equal("defaultModel" in snapshot.selected, false);
  assert.equal(snapshot.customAgents.length, 1);
  assert.equal(snapshot.customAgents[0].id, added.id);
  assert.equal("models" in snapshot.customAgents[0], false);
  assert.equal("defaultModel" in snapshot.customAgents[0], false);
});

test("removing a selected custom agent clears selection and built-ins cannot be removed", async (t) => {
  useTempCacheDir(t);
  const added = await addCustomInsightsAgent({ command: "llm", args: ["--json"] });

  await removeCustomInsightsAgent(added.id);
  const config = await getInsightsConfig({});
  assert.equal(config.configured, false);
  assert.equal(config.selected, null);
  assert.deepEqual(config.customAgents, []);

  await assert.rejects(
    () => removeCustomInsightsAgent("copilot"),
    (error) => error.statusCode === 400 && /Built-in/.test(error.message),
  );
});

test("v1 config migrates on read into one selected custom agent", async (t) => {
  const tempDir = useTempCacheDir(t);
  await fs.mkdir(tempDir, { recursive: true });
  await fs.writeFile(
    getInsightsConfigFilePath(),
    JSON.stringify({
      version: 1,
      command: "legacy-agent",
      args: ["--json"],
      timeoutMs: 45000,
      label: "Legacy Agent",
    }),
    "utf8",
  );

  const config = await getInsightsConfig({});
  assert.equal(config.version, 2);
  assert.equal(config.source, "file");
  assert.match(config.selected, /^custom:legacy-agent-[a-f0-9]{8}$/);
  assert.equal(config.customAgents.length, 1);
  assert.equal(config.customAgents[0].label, "Legacy Agent");
  assert.equal(config.customAgents[0].command, "legacy-agent");
  assert.deepEqual(config.customAgents[0].args, ["--json"]);
  assert.equal(config.customAgents[0].timeoutMs, 45000);
});

test("v1 bare Copilot config migrates to the Copilot built-in", async (t) => {
  const tempDir = useTempCacheDir(t);
  await fs.mkdir(tempDir, { recursive: true });
  await fs.writeFile(
    getInsightsConfigFilePath(),
    JSON.stringify({ version: 1, command: "copilot", args: [], label: "copilot" }),
    "utf8",
  );

  const config = await getInsightsConfig({});
  assert.equal(config.version, 2);
  assert.equal(config.source, "file");
  assert.equal(config.selected, "copilot");
  assert.deepEqual(config.customAgents, []);
});

for (const command of ["copilot", "CoPiLoT.cmd", "C:\\tools\\COPILOT.EXE"]) {
  test(`v2 built-in-equivalent custom agent ${command} is deduped on read`, async (t) => {
    const tempDir = useTempCacheDir(t);
    await fs.mkdir(tempDir, { recursive: true });
    await fs.writeFile(
      getInsightsConfigFilePath(),
      JSON.stringify({
        version: 2,
        selected: "custom:old-copilot",
        customAgents: [
          {
            id: "old-copilot",
            label: "Copilot",
            command,
            args: [],
            timeoutMs: 60000,
          },
          {
            id: "llm-agent",
            label: "llm",
            command: "llm",
            args: ["--json"],
            timeoutMs: 45000,
          },
        ],
      }),
      "utf8",
    );

    const config = await getInsightsConfig({});
    assert.equal(config.selected, "copilot");
    assert.equal(config.customAgents.length, 1);
    assert.equal(config.customAgents[0].id, "llm-agent");
    assert.equal(config.customAgents[0].command, "llm");
    assert.deepEqual(config.customAgents[0].args, ["--json"]);

    const snapshot = await getInsightsConfigSnapshot(
      {},
      { resolveCopilotInvocation: () => null, resolveClaudeInvocation: () => null },
    );
    assert.deepEqual(
      snapshot.customAgents.map((agent) => agent.command),
      ["llm"],
    );

    const raw = JSON.parse(await fs.readFile(getInsightsConfigFilePath(), "utf8"));
    assert.equal(raw.selected, "copilot");
    assert.equal(raw.customAgents.length, 1);
    assert.equal(raw.customAgents[0].command, "llm");
  });
}

for (const { command, id, label } of [
  { command: "copilot", id: "copilot", label: "Copilot" },
  { command: "claude", id: "claude", label: "Claude Code" },
]) {
  test(`adding a custom ${command} command selects the built-in without creating a custom agent`, async (t) => {
    useTempCacheDir(t);

    const added = await addCustomInsightsAgent({
      command,
      args: [],
      label,
    });

    assert.equal(added.id, id);
    assert.equal(added.builtin, true);

    const config = await getInsightsConfig({});
    assert.equal(config.selected, id);
    assert.deepEqual(config.customAgents, []);

    const raw = JSON.parse(await fs.readFile(getInsightsConfigFilePath(), "utf8"));
    assert.equal(raw.selected, id);
    assert.deepEqual(raw.customAgents, []);
  });
}

test("env overrides win over the on-disk file and report an ephemeral custom agent", async (t) => {
  useTempCacheDir(t);
  await addCustomInsightsAgent({ command: "anthropic-cli", args: ["-p"], label: "Anthropic CLI" });

  const env = {
    BUDGET_BUDDY_INSIGHTS_CMD: "ollama",
    BUDGET_BUDDY_INSIGHTS_ARGS: '["run","llama3"]',
  };
  const config = await getInsightsConfig(env);
  assert.equal(config.configured, true);
  assert.equal(config.source, "env");
  assert.equal(config.selected, "custom:env");
  assert.equal(config.customAgents.length, 1);
  assert.equal(config.customAgents[0].command, "ollama");
  assert.deepEqual(config.customAgents[0].args, ["run", "llama3"]);

  const selected = await getSelectedInsightsAgent(env);
  assert.equal(selected.id, "custom:env");
  assert.equal(selected.label, "ollama");
  assert.equal(selected.available, true);
});

test("env override tolerates malformed args JSON by using no args", async (t) => {
  useTempCacheDir(t);

  const selected = await getSelectedInsightsAgent({
    BUDGET_BUDDY_INSIGHTS_CMD: "codex",
    BUDGET_BUDDY_INSIGHTS_ARGS: "not-json",
  });

  assert.equal(selected.command, "codex");
  assert.deepEqual(selected.args, []);
});

test("env Copilot override uses the safe Copilot resolver path", async (t) => {
  useTempCacheDir(t);

  const selected = await getSelectedInsightsAgent(
    { BUDGET_BUDDY_INSIGHTS_CMD: "copilot" },
    {
      resolveCopilotInvocation: () => ({
        command: "node",
        args: ["loader.js", "--prompt", "{prompt}", "--allow-all-tools"],
      }),
    },
  );

  assert.equal(selected.id, "custom:env");
  assert.equal(selected.command, "node");
  assert.deepEqual(selected.args, ["loader.js", "--prompt", "{prompt}", "--allow-all-tools"]);
  assert.equal(selected.timeoutMs, 120000);
  assert.equal(selected.fullPermissions, true);
});

test("a corrupt config file is treated as unconfigured", async (t) => {
  const tempDir = useTempCacheDir(t);
  await fs.mkdir(tempDir, { recursive: true });
  await fs.writeFile(getInsightsConfigFilePath(), "{ not valid json", "utf8");

  const config = await getInsightsConfig({});
  assert.equal(config.configured, false);
  assert.equal(config.source, "none");
});

test("writeInsightsConfig accepts a legacy descriptor and persists v2", async (t) => {
  useTempCacheDir(t);
  const saved = await writeInsightsConfig({
    command: "anthropic-cli",
    args: ["-p"],
    label: "Anthropic CLI",
  });

  assert.equal(saved.version, 2);
  assert.match(saved.selected, /^custom:anthropic-cli-[a-f0-9]{8}$/);
  const raw = JSON.parse(await fs.readFile(getInsightsConfigFilePath(), "utf8"));
  assert.equal(raw.version, 2);
  assert.equal(raw.customAgents[0].label, "Anthropic CLI");
});

test("insights config strict permissions where the platform supports them", async (t) => {
  useTempCacheDir(t);
  await addCustomInsightsAgent({ command: "anthropic-cli", args: [] });

  if (process.platform === "win32") {
    t.skip("POSIX permission bits are not enforced on Windows");
    return;
  }

  const fileStat = await fs.stat(getInsightsConfigFilePath());
  const dirStat = await fs.stat(path.dirname(getInsightsConfigFilePath()));
  assert.equal(fileStat.mode & 0o777, 0o600);
  assert.equal(dirStat.mode & 0o777, 0o700);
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
