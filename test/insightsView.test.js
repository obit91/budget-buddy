import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveInsightsRange,
  buildGenerateLabel,
  usesArgvPromptDelivery,
  normalizeInsightModelOptions,
  resolveInsightModelSelection,
} from "../public/insightsView.js";

const TODAY = new Date(2026, 6, 18); // 2026-07-18

test("month mode with a selected month resolves to that whole month", () => {
  assert.deepEqual(resolveInsightsRange({ dateMode: "month", month: "2026-06", today: TODAY }), {
    mode: "month",
    month: "2026-06",
    start: "2026-06-01",
    end: "2026-06-30",
    label: "Jun 2026",
  });
});

test("month mode with no month picked defaults to the last 3 months", () => {
  assert.deepEqual(resolveInsightsRange({ dateMode: "month", month: "", today: TODAY }), {
    mode: "range",
    preset: "3m",
    start: "2026-04-18",
    end: "2026-07-18",
    label: "3 months back",
  });
});

test("range mode with a preset resolves via the shared preset helper", () => {
  assert.deepEqual(resolveInsightsRange({ dateMode: "range", rangePreset: "1m", today: TODAY }), {
    mode: "range",
    preset: "1m",
    start: "2026-06-18",
    end: "2026-07-18",
    label: "1 month back",
  });
});

test("range mode supports the 12-month long-term preset", () => {
  assert.deepEqual(resolveInsightsRange({ dateMode: "range", rangePreset: "12m", today: TODAY }), {
    mode: "range",
    preset: "12m",
    start: "2025-07-18",
    end: "2026-07-18",
    label: "12 months back",
  });
});

test("range mode defaults to 3m when no preset is set", () => {
  const resolved = resolveInsightsRange({ dateMode: "range", today: TODAY });
  assert.equal(resolved.preset, "3m");
  assert.equal(resolved.start, "2026-04-18");
  assert.equal(resolved.end, "2026-07-18");
  assert.equal(resolved.label, "3 months back");
});

test("range mode with an unknown preset falls back to 3m", () => {
  const resolved = resolveInsightsRange({ dateMode: "range", rangePreset: "bogus", today: TODAY });
  assert.equal(resolved.preset, "3m");
  assert.equal(resolved.label, "3 months back");
});

test("custom range parses the dd.mm.yyyy display string", () => {
  assert.deepEqual(
    resolveInsightsRange({
      dateMode: "range",
      rangePreset: "custom",
      customDateRange: "01.05.2026 to 12.06.2026",
      today: TODAY,
    }),
    {
      mode: "custom",
      preset: "custom",
      start: "2026-05-01",
      end: "2026-06-12",
      label: "01.05.2026 to 12.06.2026",
    },
  );
});

test("invalid custom range yields no dates so the caller can prompt a fix", () => {
  assert.deepEqual(
    resolveInsightsRange({
      dateMode: "range",
      rangePreset: "custom",
      customDateRange: "not a range",
      today: TODAY,
    }),
    { mode: "custom", preset: "custom", start: null, end: null, label: "Custom dates" },
  );
});

test("empty selection defaults to month mode with the 3-month fallback", () => {
  const resolved = resolveInsightsRange({ today: TODAY });
  assert.equal(resolved.mode, "range");
  assert.equal(resolved.label, "3 months back");
});

test("buildGenerateLabel appends the resolved range label", () => {
  assert.equal(buildGenerateLabel({ label: "3 months back" }), "Generate insights · 3 months back");
  assert.equal(buildGenerateLabel({ label: "Jun 2026" }), "Generate insights · Jun 2026");
});

test("buildGenerateLabel falls back to 3 months back when the label is missing", () => {
  assert.equal(buildGenerateLabel({}), "Generate insights · 3 months back");
  assert.equal(buildGenerateLabel(null), "Generate insights · 3 months back");
});

test("usesArgvPromptDelivery matches backend substring detection", () => {
  assert.equal(usesArgvPromptDelivery(["--prompt", "{prompt}"]), true);
  assert.equal(usesArgvPromptDelivery(["--input={prompt}", "--format=json"]), true);
  assert.equal(usesArgvPromptDelivery(["prefix-{prompt}-suffix"]), true);
  assert.equal(usesArgvPromptDelivery(["--prompt", "literal"]), false);
  assert.equal(usesArgvPromptDelivery(null), false);
});

test("normalizeInsightModelOptions keeps only complete string id and label pairs", () => {
  assert.deepEqual(
    normalizeInsightModelOptions([
      { id: "  auto  ", label: " Auto " },
      { id: "gpt-5-mini", label: "GPT-5 Mini" },
      { id: "", label: "Empty id" },
      { id: "missing-label" },
      { label: "Missing id" },
      { id: "numeric-label", label: 42 },
      null,
      "not-an-object",
    ]),
    [
      { id: "auto", label: "Auto" },
      { id: "gpt-5-mini", label: "GPT-5 Mini" },
    ],
  );

  assert.deepEqual(normalizeInsightModelOptions(null), []);
  assert.deepEqual(normalizeInsightModelOptions({ id: "auto", label: "Auto" }), []);
});

test("resolveInsightModelSelection prefers persisted, then default, then first option", () => {
  const agent = {
    defaultModel: "auto",
    models: [
      { id: "auto", label: "Auto" },
      { id: "gpt-5-mini", label: "GPT-5 Mini" },
    ],
  };

  assert.equal(resolveInsightModelSelection(agent, " gpt-5-mini "), "gpt-5-mini");
  assert.equal(resolveInsightModelSelection(agent, "unknown"), "auto");
  assert.equal(resolveInsightModelSelection(agent, 123), "auto");
  assert.equal(
    resolveInsightModelSelection(
      {
        defaultModel: "unknown",
        models: [
          { id: "gpt-5-mini", label: "GPT-5 Mini" },
          { id: "gpt-5.4", label: "GPT-5.4" },
        ],
      },
      "missing",
    ),
    "gpt-5-mini",
  );
  assert.equal(resolveInsightModelSelection({ models: [] }, "auto"), "");
  assert.equal(resolveInsightModelSelection(null, "auto"), "");
});
