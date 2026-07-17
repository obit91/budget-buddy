import test from "node:test";
import assert from "node:assert/strict";
import {
  isAllowedHost,
  isAllowedOrigin,
  validateSyncRequest,
} from "../src/server.js";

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
