import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRiseUpMcpEnv,
  parseToolResponse,
  validateBudgetResponse,
  validateTransactionsResponse,
} from "../src/riseupMcpClient.js";

test("MCP child environment is allowlisted", () => {
  const env = buildRiseUpMcpEnv({
    RISEUP_PAT: "placeholder",
    RISEUP_API_BASE: "https://example.invalid",
    PATH: "bin",
    SECRET_TOKEN: "do-not-forward",
  });

  assert.equal(env.RISEUP_PAT, "placeholder");
  assert.equal(env.RISEUP_API_BASE, "https://example.invalid");
  assert.equal(env.PATH, "bin");
  assert.equal("SECRET_TOKEN" in env, false);
});

test("MCP tool responses must be JSON with expected shapes", () => {
  assert.deepEqual(
    parseToolResponse({ content: [{ type: "text", text: "{\"transactions\":[]}" }] }),
    { transactions: [] },
  );
  assert.throws(
    () => parseToolResponse({ content: [{ type: "text", text: "not json" }] }),
    /malformed JSON/,
  );

  assert.deepEqual(validateTransactionsResponse({ transactions: [] }), { transactions: [] });
  assert.throws(() => validateTransactionsResponse({}), /invalid transactions response/);
  assert.deepEqual(validateBudgetResponse({ envelopes: [] }), { envelopes: [] });
  assert.throws(() => validateBudgetResponse({ envelopes: {} }), /invalid budget envelope list/);
});
