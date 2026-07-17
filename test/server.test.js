import test from "node:test";
import assert from "node:assert/strict";
import {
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
