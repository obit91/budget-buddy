import test from "node:test";
import assert from "node:assert/strict";
import { resolveInsightsRange } from "../src/insightsRange.js";

const TODAY = new Date(2026, 6, 18); // 2026-07-18 (local time).

test("missing range defaults to the last 3 months", () => {
  const range = resolveInsightsRange(undefined, TODAY);
  assert.equal(range.start, "2026-04-18");
  assert.equal(range.end, "2026-07-18");
  assert.equal(range.label, "3 months back");

  const nullRange = resolveInsightsRange(null, TODAY);
  assert.equal(nullRange.start, "2026-04-18");
  assert.equal(nullRange.end, "2026-07-18");
});

test("range mode resolves presets like the client helper", () => {
  assert.deepEqual(resolveInsightsRange({ mode: "range", preset: "1d" }, TODAY), {
    start: "2026-07-17",
    end: "2026-07-18",
    label: "1 day back",
  });
  assert.deepEqual(resolveInsightsRange({ mode: "range", preset: "1w" }, TODAY), {
    start: "2026-07-11",
    end: "2026-07-18",
    label: "1 week back",
  });
  assert.deepEqual(resolveInsightsRange({ mode: "range", preset: "6m" }, TODAY), {
    start: "2026-01-18",
    end: "2026-07-18",
    label: "6 months back",
  });
  assert.deepEqual(resolveInsightsRange({ mode: "range", preset: "12m" }, TODAY), {
    start: "2025-07-18",
    end: "2026-07-18",
    label: "12 months back",
  });
  // Unknown preset falls back to 3m, mirroring getPresetDateRange's default.
  assert.equal(resolveInsightsRange({ mode: "range", preset: "nope" }, TODAY).start, "2026-04-18");
});

test("range mode honors pre-resolved start/end forwarded by the frontend", () => {
  const range = resolveInsightsRange(
    { mode: "range", preset: "3m", start: "2026-04-18", end: "2026-07-18", label: "3 months back" },
    TODAY,
  );
  assert.deepEqual(range, { start: "2026-04-18", end: "2026-07-18", label: "3 months back" });
});

test("a bare pre-resolved span is accepted and validated", () => {
  const range = resolveInsightsRange({ start: "2026-05-01", end: "2026-06-30" }, TODAY);
  assert.equal(range.start, "2026-05-01");
  assert.equal(range.end, "2026-06-30");
  assert.equal(range.label, "2026-05-01 → 2026-06-30");
});

test("custom mode requires explicit valid dates", () => {
  const range = resolveInsightsRange(
    { mode: "custom", start: "2026-01-01", end: "2026-03-31", label: "Q1" },
    TODAY,
  );
  assert.deepEqual(range, { start: "2026-01-01", end: "2026-03-31", label: "Q1" });
});

test("month mode resolves to the whole-month span", () => {
  assert.deepEqual(resolveInsightsRange({ mode: "month", month: "2026-02" }, TODAY), {
    start: "2026-02-01",
    end: "2026-02-28",
    label: "2026-02",
  });
  // Leap year February.
  assert.deepEqual(resolveInsightsRange({ mode: "month", month: "2024-02" }, TODAY), {
    start: "2024-02-01",
    end: "2024-02-29",
    label: "2024-02",
  });
  assert.deepEqual(resolveInsightsRange({ mode: "month", month: "2026-12" }, TODAY), {
    start: "2026-12-01",
    end: "2026-12-31",
    label: "2026-12",
  });
});

test("spans longer than 24 months are clamped forward from the end", () => {
  const range = resolveInsightsRange(
    { mode: "custom", start: "2020-01-01", end: "2026-07-18" },
    TODAY,
  );
  assert.equal(range.end, "2026-07-18");
  assert.equal(range.start, "2024-07-18");
});

test("invalid ranges throw an INVALID_RANGE error", () => {
  const invalidCases = [
    { mode: "custom", start: "2026-07-18", end: "2026-04-18" }, // start > end
    { mode: "custom", start: "not-a-date", end: "2026-07-18" },
    { mode: "custom", start: "2026-13-01", end: "2026-07-18" }, // bad month
    { mode: "custom", start: "2026-02-30", end: "2026-07-18" }, // no such day
    { mode: "month", month: "2026-13" },
    { mode: "month", month: "2026" },
    { mode: "range", preset: "custom" }, // custom preset without dates
    [],
    42,
  ];

  for (const input of invalidCases) {
    assert.throws(
      () => resolveInsightsRange(input, TODAY),
      (error) => error.code === "INVALID_RANGE" && error.statusCode === 400,
      `expected INVALID_RANGE for ${JSON.stringify(input)}`,
    );
  }
});
