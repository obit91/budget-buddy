import test from "node:test";
import assert from "node:assert/strict";
import {
  handleInsightsConfigAction,
  handleInsightsConfigGet,
  isAllowedHost,
  isAllowedOrigin,
  validateSyncRequest,
} from "../src/server.js";
import { validateExclusionRequest } from "../src/exclusions.js";

test("API host and origin checks allow only loopback callers", () => {
  assert.equal(isAllowedHost("localhost:3333"), true);
  assert.equal(isAllowedHost("127.0.0.1:3333"), true);
  assert.equal(isAllowedHost("[::1]:3333"), true);
  assert.equal(isAllowedHost("192.168.1.20:3333"), false);
  assert.equal(isAllowedHost("example.com"), false);

  assert.equal(isAllowedOrigin(undefined), true);
  assert.equal(isAllowedOrigin("http://localhost:3333"), true);
  assert.equal(isAllowedOrigin("http://127.0.0.1:3333"), true);
  assert.equal(isAllowedOrigin("http://example.com"), false);
  assert.equal(isAllowedOrigin("null"), false);
});

test("sync requests validate mode and clamp month counts", () => {
  assert.deepEqual(validateSyncRequest({ mode: "recent", months: 99 }), {
    mode: "recent",
    months: 12,
  });
  assert.deepEqual(validateSyncRequest({ mode: "older", months: -4 }), {
    mode: "older",
    months: 1,
  });
  assert.deepEqual(validateSyncRequest({}), { mode: "recent", months: 2 });

  assert.throws(() => validateSyncRequest({ mode: "unsafe" }), /Invalid sync mode/);
});

test("POST /api/exclusions requests validate type, value, and flag", () => {
  assert.deepEqual(validateExclusionRequest({ type: "merchant", value: "Wolt", excluded: true }), {
    type: "merchant",
    value: "Wolt",
    excluded: true,
  });
  assert.deepEqual(validateExclusionRequest({ type: "category", value: "  Dining  " }), {
    type: "category",
    value: "Dining",
    excluded: true,
  });
  assert.deepEqual(validateExclusionRequest({ type: "transaction", value: "txn-1", excluded: false }), {
    type: "transaction",
    value: "txn-1",
    excluded: false,
  });

  assert.throws(() => validateExclusionRequest({ type: "account", value: "x" }), /Invalid exclusion type/);
  assert.throws(() => validateExclusionRequest({ type: "merchant", value: "   " }), /value is required/);
  assert.throws(() => validateExclusionRequest({ type: "merchant" }), /value is required/);
  assert.throws(
    () => validateExclusionRequest({ type: "merchant", value: "Wolt", excluded: "yes" }),
    /must be a boolean/,
  );
});

test("GET /api/insights/config returns the config snapshot shape", async () => {
  const snapshot = {
    configured: true,
    selected: {
      id: "copilot",
      label: "GitHub Copilot CLI",
      builtin: true,
      argvPrompt: true,
      fullPermissions: true,
      available: true,
    },
    builtins: [
      {
        id: "copilot",
        label: "GitHub Copilot CLI",
        builtin: true,
        argvPrompt: true,
        fullPermissions: true,
        available: true,
      },
    ],
    customAgents: [],
  };

  const result = await handleInsightsConfigGet({
    env: {},
    getSnapshot: async (env) => {
      assert.deepEqual(env, {});
      return snapshot;
    },
  });

  assert.deepEqual(result, snapshot);
});

test("POST /api/insights/config supports select, add, and remove actions", async () => {
  const calls = [];
  const snapshot = {
    configured: false,
    selected: null,
    builtins: [],
    customAgents: [],
  };
  const deps = {
    env: {},
    selectAgent: async (id) => calls.push(["select", id]),
    addAgent: async (body) => calls.push(["add", body.command, body.args, body.label]),
    removeAgent: async (id) => calls.push(["remove", id]),
    getSnapshot: async () => snapshot,
  };

  assert.deepEqual(
    await handleInsightsConfigAction({ action: "select", agent: "copilot" }, deps),
    snapshot,
  );
  assert.deepEqual(
    await handleInsightsConfigAction(
      { action: "add", command: "llm", args: ["--json"], label: "Local LLM" },
      deps,
    ),
    snapshot,
  );
  assert.deepEqual(
    await handleInsightsConfigAction({ action: "remove", id: "custom:local-llm" }, deps),
    snapshot,
  );

  assert.deepEqual(calls, [
    ["select", "copilot"],
    ["add", "llm", ["--json"], "Local LLM"],
    ["remove", "custom:local-llm"],
  ]);
});

test("POST /api/insights/config rejects invalid actions with 400", async () => {
  await assert.rejects(
    () => handleInsightsConfigAction({ action: "rename", id: "copilot" }),
    (error) => error.statusCode === 400 && /Invalid insights config action/.test(error.message),
  );
});
