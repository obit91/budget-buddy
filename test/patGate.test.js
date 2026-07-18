import test from "node:test";
import assert from "node:assert/strict";
import {
  handlePatStatus,
  handlePatSubmission,
  validatePatInput,
} from "../src/server.js";
import { verifyRiseUpPat } from "../src/riseupMcpClient.js";

const SECRET_PAT = "super-secret-riseup-token-value";

test("validatePatInput rejects empty, non-string, and oversized tokens with 400", () => {
  assert.throws(() => validatePatInput({}), (error) => error.statusCode === 400);
  assert.throws(() => validatePatInput({ pat: "" }), (error) => error.statusCode === 400);
  assert.throws(() => validatePatInput({ pat: "   " }), (error) => error.statusCode === 400);
  assert.throws(() => validatePatInput({ pat: 12345 }), (error) => error.statusCode === 400);
  assert.throws(() => validatePatInput({ pat: null }), (error) => error.statusCode === 400);
  assert.throws(
    () => validatePatInput({ pat: "x".repeat(4097) }),
    (error) => error.statusCode === 400,
  );

  assert.equal(validatePatInput({ pat: "  good-token  " }), "good-token");
});

test("POST /api/pat persists and updates env only when the token verifies", async () => {
  const calls = { persist: [], applyEnv: [], reset: 0 };
  const result = await handlePatSubmission(
    { pat: `  ${SECRET_PAT}  ` },
    {
      verify: async ({ pat }) => {
        assert.equal(pat, SECRET_PAT);
        return { state: "valid" };
      },
      persist: async (pat) => calls.persist.push(pat),
      applyEnv: (pat) => calls.applyEnv.push(pat),
      resetClient: async () => {
        calls.reset += 1;
      },
    },
  );

  assert.deepEqual(result, { status: 200, body: { ok: true, state: "valid" } });
  assert.deepEqual(calls.persist, [SECRET_PAT]);
  assert.deepEqual(calls.applyEnv, [SECRET_PAT]);
  assert.equal(calls.reset, 1);
});

test("POST /api/pat never persists an invalid token and returns a generic message", async () => {
  let persisted = false;
  const result = await handlePatSubmission(
    { pat: SECRET_PAT },
    {
      verify: async () => ({ state: "invalid" }),
      persist: async () => {
        persisted = true;
      },
      applyEnv: () => {},
      resetClient: async () => {},
    },
  );

  assert.equal(persisted, false);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.ok, false);
  assert.equal(result.body.state, "invalid");
  assert.equal(JSON.stringify(result).includes(SECRET_PAT), false);
});

test("POST /api/pat maps unexpected verification failures to the error state", async () => {
  const result = await handlePatSubmission(
    { pat: SECRET_PAT },
    {
      verify: async () => ({ state: "error" }),
      persist: async () => assert.fail("must not persist on error"),
      applyEnv: () => assert.fail("must not update env on error"),
      resetClient: async () => assert.fail("must not reset client on error"),
    },
  );

  assert.equal(result.body.ok, false);
  assert.equal(result.body.state, "error");
  assert.equal(JSON.stringify(result).includes(SECRET_PAT), false);
});

test("POST /api/pat responses never contain the token", async () => {
  const states = ["valid", "invalid", "error", "missing"];
  for (const state of states) {
    const result = await handlePatSubmission(
      { pat: SECRET_PAT },
      {
        verify: async () => ({ state }),
        persist: async () => {},
        applyEnv: () => {},
        resetClient: async () => {},
      },
    );
    assert.equal(JSON.stringify(result).includes(SECRET_PAT), false);
  }
});

test("POST /api/pat surfaces a redacted connection log on failure", async () => {
  const invalid = await handlePatSubmission(
    { pat: SECRET_PAT },
    {
      verify: async () => ({ state: "invalid", detail: "  Unauthorized: token rejected.  " }),
      persist: async () => assert.fail("must not persist on invalid"),
      applyEnv: () => {},
      resetClient: async () => {},
    },
  );

  assert.equal(invalid.body.ok, false);
  assert.equal(invalid.body.state, "invalid");
  assert.equal(invalid.body.log, "Unauthorized: token rejected.");

  const errored = await handlePatSubmission(
    { pat: SECRET_PAT },
    {
      verify: async () => ({ state: "error", detail: "socket hang up" }),
      persist: async () => {},
      applyEnv: () => {},
      resetClient: async () => {},
    },
  );

  assert.equal(errored.body.state, "error");
  assert.equal(errored.body.log, "socket hang up");
});

test("POST /api/pat omits the log field when verification reports no detail", async () => {
  const result = await handlePatSubmission(
    { pat: SECRET_PAT },
    {
      verify: async () => ({ state: "invalid" }),
      persist: async () => {},
      applyEnv: () => {},
      resetClient: async () => {},
    },
  );

  assert.equal("log" in result.body, false);
});

test("GET /api/pat-status includes the connection detail when present", async () => {
  const withDetail = await handlePatStatus({
    verify: async () => ({ state: "error", detail: "  ETIMEDOUT reaching RiseUp MCP  " }),
    env: { RISEUP_PAT: SECRET_PAT },
  });
  assert.equal(withDetail.state, "error");
  assert.equal(withDetail.detail, "ETIMEDOUT reaching RiseUp MCP");
  assert.equal(JSON.stringify(withDetail).includes(SECRET_PAT), false);

  const withoutDetail = await handlePatStatus({
    verify: async () => ({ state: "valid" }),
    env: { RISEUP_PAT: SECRET_PAT },
  });
  assert.equal("detail" in withoutDetail, false);
});

test("GET /api/pat-status reports configured and valid flags from the verifier", async () => {
  const valid = await handlePatStatus({
    verify: async () => ({ state: "valid" }),
    env: { RISEUP_PAT: SECRET_PAT },
  });
  assert.deepEqual(valid, { configured: true, valid: true, state: "valid" });
  assert.equal(JSON.stringify(valid).includes(SECRET_PAT), false);

  const missing = await handlePatStatus({
    verify: async () => ({ state: "missing" }),
    env: {},
  });
  assert.deepEqual(missing, { configured: false, valid: false, state: "missing" });

  const invalid = await handlePatStatus({
    verify: async () => ({ state: "invalid" }),
    env: { RISEUP_PAT: SECRET_PAT },
  });
  assert.deepEqual(invalid, { configured: true, valid: false, state: "invalid" });
});

test("verifyRiseUpPat returns missing without probing when no token is configured", async () => {
  let probed = false;
  const result = await verifyRiseUpPat({
    pat: "   ",
    probe: async () => {
      probed = true;
    },
  });

  assert.deepEqual(result, { state: "missing" });
  assert.equal(probed, false);
});

test("verifyRiseUpPat classifies probe outcomes without touching the network", async () => {
  assert.deepEqual(
    await verifyRiseUpPat({ pat: "token", probe: async () => undefined }),
    { state: "valid" },
  );

  const authError = new Error("verification call failed");
  authError.verifyState = "invalid";
  assert.deepEqual(
    await verifyRiseUpPat({ pat: "token", probe: async () => Promise.reject(authError) }),
    { state: "invalid", detail: "verification call failed" },
  );

  assert.deepEqual(
    await verifyRiseUpPat({
      pat: "token",
      probe: async () => Promise.reject(new Error("Request failed with status code 401")),
    }),
    { state: "invalid", detail: "Request failed with status code 401" },
  );

  assert.deepEqual(
    await verifyRiseUpPat({
      pat: "token",
      probe: async () => Promise.reject(new Error("socket hang up")),
    }),
    { state: "error", detail: "socket hang up" },
  );
});

test("verifyRiseUpPat prefers the probe error detail over its message", async () => {
  const detailedError = new Error("RiseUp MCP verification call failed.");
  detailedError.verifyState = "invalid";
  detailedError.detail = "Unauthorized: credential rejected by RiseUp.";

  const result = await verifyRiseUpPat({
    pat: "distinct-pat-abc",
    probe: async () => Promise.reject(detailedError),
  });

  assert.deepEqual(result, {
    state: "invalid",
    detail: "Unauthorized: credential rejected by RiseUp.",
  });
});

test("verifyRiseUpPat redacts the token if it ever appears in the failure detail", async () => {
  const leaky = new Error(`Bad request for token super-secret-riseup-token-value`);

  const result = await verifyRiseUpPat({
    pat: SECRET_PAT,
    probe: async () => Promise.reject(leaky),
  });

  assert.equal(result.state, "error");
  assert.equal(result.detail.includes(SECRET_PAT), false);
  assert.match(result.detail, /\*\*\*/);
});

test("verifyRiseUpPat times out slow probes into the error state", async () => {
  const result = await verifyRiseUpPat({
    pat: "token",
    timeoutMs: 20,
    probe: (_pat, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener(
          "abort",
          () => reject(new Error("RiseUp MCP verification aborted.")),
          { once: true },
        );
      }),
  });

  assert.equal(result.state, "error");
  assert.match(result.detail, /did not respond within 20 ms/);
});
