import test from "node:test";
import assert from "node:assert/strict";
import { handleInsightsGenerate } from "../src/server.js";
import {
  CLAUDE_DEFAULT_MODEL,
  CLAUDE_MODEL_OPTIONS,
  COPILOT_ANALYST_AGENT,
  COPILOT_DEFAULT_MODEL,
  COPILOT_MODEL_OPTIONS,
} from "../src/insightsBuiltins.js";

const configuredAgent = {
  id: "custom:test-agent",
  label: "Test Agent",
  command: "test-agent",
  args: [],
  timeoutMs: 60000,
  builtin: false,
  argvPrompt: false,
  fullPermissions: false,
  available: true,
};

const copilotAgent = {
  id: "copilot",
  label: "GitHub Copilot CLI",
  command: "node",
  args: ["loader.js", "--prompt", "{prompt}", "--allow-all-tools"],
  timeoutMs: 120000,
  builtin: true,
  argvPrompt: true,
  fullPermissions: true,
  available: true,
  models: COPILOT_MODEL_OPTIONS,
  defaultModel: COPILOT_DEFAULT_MODEL,
};

const claudeAgent = {
  id: "claude",
  label: "Claude CLI",
  command: "claude.exe",
  args: ["--print", "{prompt}"],
  timeoutMs: 120000,
  builtin: true,
  argvPrompt: true,
  fullPermissions: false,
  available: true,
  models: CLAUDE_MODEL_OPTIONS,
  defaultModel: CLAUDE_DEFAULT_MODEL,
};

function baseDeps(overrides = {}) {
  return {
    getSelectedAgent: async () => configuredAgent,
    loadCache: async () => ({ months: {} }),
    loadExclusions: async () => ({}),
    runAgent: async () => ({
      state: "ok",
      stdout: JSON.stringify({ insights: [{ title: "Net positive", body: "Income exceeded expenses." }] }),
    }),
    now: () => "2026-07-18T05:10:00.000Z",
    state: { running: false },
    ...overrides,
  };
}

test("generate requires explicit consent", async () => {
  const missing = await handleInsightsGenerate({}, baseDeps());
  assert.equal(missing.status, 400);
  assert.equal(missing.body.state, "consent_required");
  assert.equal(missing.body.error, "consent_required");

  const declined = await handleInsightsGenerate({ consent: false }, baseDeps());
  assert.equal(declined.status, 400);
  assert.equal(declined.body.state, "consent_required");
});

test("generate returns not_configured (200) when no agent is selected", async () => {
  const result = await handleInsightsGenerate(
    { consent: true },
    baseDeps({ getSelectedAgent: async () => null }),
  );

  assert.equal(result.status, 200);
  assert.equal(result.body.state, "not_configured");
  assert.deepEqual(result.body.insights, []);
  assert.equal(result.body.range, null);
  assert.equal(result.body.agent, null);
});

test("generate returns agent_unavailable (200) when the selected built-in is unavailable", async () => {
  let ran = false;
  const result = await handleInsightsGenerate(
    { consent: true },
    baseDeps({
      getSelectedAgent: async () => ({
        id: "copilot",
        label: "GitHub Copilot CLI",
        builtin: true,
        argvPrompt: true,
        fullPermissions: true,
        available: false,
        unavailableReason: "copilot_not_installed",
      }),
      runAgent: async () => {
        ran = true;
        return { state: "ok", stdout: "{}" };
      },
    }),
  );

  assert.equal(result.status, 200);
  assert.equal(result.body.state, "agent_unavailable");
  assert.equal(result.body.agent.id, "copilot");
  assert.equal(result.body.agent.available, false);
  assert.match(result.body.message, /npm install -g @github\/copilot/);
  assert.equal(ran, false);
});

test("generate returns invalid_range (400) for a bad range", async () => {
  const result = await handleInsightsGenerate(
    { consent: true, range: { mode: "custom", start: "2026-07-18", end: "2026-01-01" } },
    baseDeps(),
  );

  assert.equal(result.status, 400);
  assert.equal(result.body.state, "invalid_range");
  assert.equal(result.body.agent.label, "Test Agent");
});

test("generate runs the full pipeline and returns ok with parsed insights", async () => {
  const state = { running: false };
  const result = await handleInsightsGenerate({ consent: true }, baseDeps({ state }));

  assert.equal(result.status, 200);
  assert.equal(result.body.state, "ok");
  assert.equal(result.body.generatedAt, "2026-07-18T05:10:00.000Z");
  assert.equal(result.body.agent.id, "custom:test-agent");
  assert.equal(result.body.agent.label, "Test Agent");
  assert.equal(result.body.agent.available, true);
  assert.equal(result.body.range.label, "3 months back");
  assert.equal(result.body.insights.length, 1);
  assert.equal(result.body.insights[0].title, "Net positive");
  assert.ok(typeof result.body.raw === "string");
  // The in-flight guard is released after the run completes.
  assert.equal(state.running, false);
});

test("generate includes model options in response agent only for built-ins with models", async () => {
  const expectedPublicModels = COPILOT_MODEL_OPTIONS.map((model) => ({
    id: model.id,
    label: model.label,
  }));
  const expectedClaudeModels = CLAUDE_MODEL_OPTIONS.map((model) => ({
    id: model.id,
    label: model.label,
  }));

  const copilotResult = await handleInsightsGenerate(
    { consent: true },
    baseDeps({ getSelectedAgent: async () => copilotAgent }),
  );

  assert.equal(copilotResult.status, 200);
  assert.equal(copilotResult.body.state, "ok");
  assert.deepEqual(copilotResult.body.agent.models, expectedPublicModels);
  assert.equal(copilotResult.body.agent.defaultModel, COPILOT_DEFAULT_MODEL);

  const claudeResult = await handleInsightsGenerate(
    { consent: true },
    baseDeps({ getSelectedAgent: async () => claudeAgent }),
  );

  assert.equal(claudeResult.status, 200);
  assert.equal(claudeResult.body.state, "ok");
  assert.deepEqual(claudeResult.body.agent.models, expectedClaudeModels);
  assert.equal(claudeResult.body.agent.defaultModel, CLAUDE_DEFAULT_MODEL);

  const customResult = await handleInsightsGenerate({ consent: true }, baseDeps());

  assert.equal(customResult.status, 200);
  assert.equal(customResult.body.state, "ok");
  assert.equal(Object.hasOwn(customResult.body.agent, "models"), false);
  assert.equal(Object.hasOwn(customResult.body.agent, "defaultModel"), false);
});

test("generate appends the Budget Analyst Copilot agent and a validated model", async () => {
  const concreteModel = COPILOT_MODEL_OPTIONS.find((model) => model.id !== COPILOT_DEFAULT_MODEL).id;
  let seenConfig = null;

  await handleInsightsGenerate(
    { consent: true, model: concreteModel },
    baseDeps({
      getSelectedAgent: async () => copilotAgent,
      runAgent: async (config) => {
        seenConfig = config;
        return { state: "ok", stdout: JSON.stringify({ insights: [] }) };
      },
    }),
  );

  assert.deepEqual(seenConfig.args, [
    "loader.js",
    "--prompt",
    "{prompt}",
    "--allow-all-tools",
    "--agent",
    COPILOT_ANALYST_AGENT,
    "--model",
    concreteModel,
  ]);
});

test("generate appends a validated Claude model without a Copilot agent flag", async () => {
  const concreteModel = "sonnet";
  let seenConfig = null;

  await handleInsightsGenerate(
    { consent: true, model: concreteModel },
    baseDeps({
      getSelectedAgent: async () => claudeAgent,
      runAgent: async (config) => {
        seenConfig = config;
        return { state: "ok", stdout: JSON.stringify({ insights: [] }) };
      },
    }),
  );

  assert.deepEqual(seenConfig.args, [
    "--print",
    "{prompt}",
    "--model",
    concreteModel,
  ]);
});

test("generate omits Copilot model for auto or invalid selections", async () => {
  for (const body of [
    { consent: true, model: COPILOT_DEFAULT_MODEL },
    { consent: true, model: "untrusted-model" },
    { consent: true },
  ]) {
    let seenConfig = null;
    await handleInsightsGenerate(
      body,
      baseDeps({
        getSelectedAgent: async () => copilotAgent,
        runAgent: async (config) => {
          seenConfig = config;
          return { state: "ok", stdout: JSON.stringify({ insights: [] }) };
        },
      }),
    );

    assert.ok(seenConfig.args.includes("--agent"));
    assert.equal(seenConfig.args[seenConfig.args.indexOf("--agent") + 1], COPILOT_ANALYST_AGENT);
    assert.equal(seenConfig.args.includes("--model"), false);
  }
});

test("generate omits Claude model for auto or invalid selections", async () => {
  for (const body of [
    { consent: true, model: CLAUDE_DEFAULT_MODEL },
    { consent: true, model: "untrusted-model" },
    { consent: true },
  ]) {
    let seenConfig = null;
    await handleInsightsGenerate(
      body,
      baseDeps({
        getSelectedAgent: async () => claudeAgent,
        runAgent: async (config) => {
          seenConfig = config;
          return { state: "ok", stdout: JSON.stringify({ insights: [] }) };
        },
      }),
    );

    assert.equal(seenConfig.args.includes("--agent"), false);
    assert.equal(seenConfig.args.includes("--model"), false);
  }
});

test("generate does not forward unlisted Copilot model strings", async () => {
  const untrustedModel = "evil; rm -rf";
  let seenConfig = null;

  await handleInsightsGenerate(
    { consent: true, model: untrustedModel },
    baseDeps({
      getSelectedAgent: async () => copilotAgent,
      runAgent: async (config) => {
        seenConfig = config;
        return { state: "ok", stdout: JSON.stringify({ insights: [] }) };
      },
    }),
  );

  assert.equal(seenConfig.args.includes("--agent"), true);
  assert.equal(seenConfig.args[seenConfig.args.indexOf("--agent") + 1], COPILOT_ANALYST_AGENT);
  assert.equal(seenConfig.args.includes("--model"), false);
  assert.equal(seenConfig.args.includes(untrustedModel), false);
});

test("generate does not forward unlisted Claude model strings", async () => {
  const untrustedModel = "evil; rm -rf";
  let seenConfig = null;

  await handleInsightsGenerate(
    { consent: true, model: untrustedModel },
    baseDeps({
      getSelectedAgent: async () => claudeAgent,
      runAgent: async (config) => {
        seenConfig = config;
        return { state: "ok", stdout: JSON.stringify({ insights: [] }) };
      },
    }),
  );

  assert.equal(seenConfig.args.includes("--agent"), false);
  assert.equal(seenConfig.args.includes("--model"), false);
  assert.equal(seenConfig.args.includes(untrustedModel), false);
});

test("generate leaves custom agent argv unchanged even when a model is requested", async () => {
  let seenConfig = null;
  await handleInsightsGenerate(
    { consent: true, model: "gpt-5-mini" },
    baseDeps({
      runAgent: async (config) => {
        seenConfig = config;
        return { state: "ok", stdout: JSON.stringify({ insights: [] }) };
      },
    }),
  );

  assert.deepEqual(seenConfig.args, configuredAgent.args);
  assert.equal(seenConfig.args.includes("--agent"), false);
  assert.equal(seenConfig.args.includes("--model"), false);
});

test("generate passes through agent_error and timeout states (200)", async () => {
  const agentError = await handleInsightsGenerate(
    { consent: true },
    baseDeps({ runAgent: async () => ({ state: "agent_error", message: "generic failure" }) }),
  );
  assert.equal(agentError.status, 200);
  assert.equal(agentError.body.state, "agent_error");
  assert.deepEqual(agentError.body.insights, []);
  assert.equal(agentError.body.message, "generic failure");

  const timeout = await handleInsightsGenerate(
    { consent: true },
    baseDeps({ runAgent: async () => ({ state: "timeout", message: "timed out" }) }),
  );
  assert.equal(timeout.status, 200);
  assert.equal(timeout.body.state, "timeout");
});

test("generate enforces a single in-flight generation", async () => {
  const result = await handleInsightsGenerate(
    { consent: true },
    baseDeps({ state: { running: true } }),
  );

  assert.equal(result.status, 409);
  assert.equal(result.body.state, "busy");
});
