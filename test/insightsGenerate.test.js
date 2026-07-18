import test from "node:test";
import assert from "node:assert/strict";
import { handleInsightsGenerate } from "../src/server.js";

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
