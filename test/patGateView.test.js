import test from "node:test";
import assert from "node:assert/strict";
import { resolveGateView, setupNoticeForState, formatConnectionLog, PAT_VIEWS } from "../public/patGateView.js";

test("resolveGateView maps PAT states to gate views", () => {
  assert.equal(resolveGateView("valid"), PAT_VIEWS.APP);
  assert.equal(resolveGateView("missing"), PAT_VIEWS.SETUP);
  assert.equal(resolveGateView("invalid"), PAT_VIEWS.SETUP);
  assert.equal(resolveGateView("error"), PAT_VIEWS.ERROR);
});

test("resolveGateView falls back to the setup screen for unknown states", () => {
  assert.equal(resolveGateView("weird"), PAT_VIEWS.SETUP);
  assert.equal(resolveGateView(undefined), PAT_VIEWS.SETUP);
  assert.equal(resolveGateView(null), PAT_VIEWS.SETUP);
});

test("setupNoticeForState prompts re-entry only for invalid tokens", () => {
  assert.match(setupNoticeForState("invalid"), /no longer valid/i);
  assert.equal(setupNoticeForState("missing"), "");
  assert.equal(setupNoticeForState("valid"), "");
  assert.equal(setupNoticeForState("error"), "");
});

test("formatConnectionLog trims usable detail and drops empty values", () => {
  assert.equal(formatConnectionLog("  socket hang up \n"), "socket hang up");
  assert.equal(formatConnectionLog(""), "");
  assert.equal(formatConnectionLog("   "), "");
  assert.equal(formatConnectionLog(undefined), "");
  assert.equal(formatConnectionLog(null), "");
  assert.equal(formatConnectionLog(12345), "");
});

test("formatConnectionLog caps very long logs with an ellipsis", () => {
  const long = "x".repeat(5000);
  const formatted = formatConnectionLog(long);
  assert.equal(formatted.length, 2001);
  assert.ok(formatted.endsWith("…"));
});
