// Pure helpers for the AI insights panel.
//
// These translate the Transactions page's current date selection into the range
// payload the one-click "Generate insights" action sends to the server, and into
// the human-readable button label. They intentionally reuse the same range
// helpers the Transactions tab uses (getPresetDateRange / parseDisplayDateRange)
// so the insights range matches what the user sees on the Transactions table
// exactly. No DOM access lives here — app.js reads the DOM and passes a plain
// selection object in, which keeps this module unit-testable.

import {
  getPresetDateRange,
  parseDisplayDateRange,
  formatDisplayDateRange,
} from "./transactionFilters.js";

const RANGE_PRESET_LABELS = {
  "1d": "1 day back",
  "1w": "1 week back",
  "1m": "1 month back",
  "3m": "3 months back",
  "6m": "6 months back",
  "12m": "12 months back",
};

const DEFAULT_LABEL = RANGE_PRESET_LABELS["3m"];
const PROMPT_ARG_PLACEHOLDER = "{prompt}";

/**
 * Resolve the Transactions date selection into a concrete generate-range.
 *
 * @param {object} selection
 * @param {"month"|"range"} [selection.dateMode]
 * @param {string} [selection.month] "YYYY-MM" (month mode)
 * @param {string} [selection.rangePreset] "1d|1w|1m|3m|6m|custom" (range mode)
 * @param {string} [selection.customDateRange] "dd.mm.yyyy to dd.mm.yyyy"
 * @param {Date} [selection.today] injectable clock for tests
 * @returns {{ mode: string, preset?: string, month?: string,
 *             start: string|null, end: string|null, label: string }}
 */
export function resolveInsightsRange(selection = {}) {
  const today = selection.today instanceof Date ? selection.today : new Date();
  const dateMode = selection.dateMode === "range" ? "range" : "month";

  if (dateMode === "month") {
    const month = String(selection.month || "").trim();
    if (/^\d{4}-\d{2}$/.test(month)) {
      const span = monthSpan(month);
      return { mode: "month", month, start: span.start, end: span.end, label: formatMonthLabel(month) };
    }
    // "All months" (no month picked) → default to the last 3 months.
    return presetRange("3m", today);
  }

  const preset = selection.rangePreset || "3m";

  if (preset === "custom") {
    const parsed = parseDisplayDateRange(selection.customDateRange);
    if (parsed) {
      return {
        mode: "custom",
        preset: "custom",
        start: parsed.start,
        end: parsed.end,
        label: formatDisplayDateRange(parsed),
      };
    }
    // Incomplete/invalid custom entry — surface it as custom with no dates so the
    // caller can prompt the user to fix the range instead of silently guessing.
    return { mode: "custom", preset: "custom", start: null, end: null, label: "Custom dates" };
  }

  return presetRange(preset, today);
}

/**
 * Build the range-bound button label, e.g. "Generate insights · 3 months back".
 *
 * @param {{ label?: string }} resolved
 * @returns {string}
 */
export function buildGenerateLabel(resolved) {
  const label =
    resolved && typeof resolved.label === "string" && resolved.label.trim() !== ""
      ? resolved.label.trim()
      : DEFAULT_LABEL;
  return `Generate insights · ${label}`;
}

/**
 * Match backend argv-prompt detection: any string arg containing "{prompt}"
 * receives the financial prompt through argv instead of stdin.
 *
 * @param {unknown} args
 * @returns {boolean}
 */
export function usesArgvPromptDelivery(args) {
  return (
    Array.isArray(args) &&
    args.some((arg) => typeof arg === "string" && arg.includes(PROMPT_ARG_PLACEHOLDER))
  );
}

/**
 * Sanitize model options from the public insights config.
 *
 * @param {unknown} models
 * @returns {{ id: string, label: string }[]}
 */
export function normalizeInsightModelOptions(models) {
  return Array.isArray(models)
    ? models
        .map((model) => {
          if (!model || typeof model !== "object") {
            return null;
          }
          const id = typeof model.id === "string" ? model.id.trim() : "";
          const label = typeof model.label === "string" ? model.label.trim() : "";
          return id && label ? { id, label } : null;
        })
        .filter(Boolean)
    : [];
}

/**
 * Pick the model id the selector should use for a model-enabled insights agent.
 *
 * @param {object|null} agent
 * @param {string|null|undefined} persistedModelId
 * @returns {string}
 */
export function resolveInsightModelSelection(agent, persistedModelId) {
  const models = normalizeInsightModelOptions(agent?.models);
  if (models.length === 0) {
    return "";
  }

  const validIds = new Set(models.map((model) => model.id));
  const persisted = typeof persistedModelId === "string" ? persistedModelId.trim() : "";
  if (validIds.has(persisted)) {
    return persisted;
  }

  const defaultModel = typeof agent?.defaultModel === "string" ? agent.defaultModel.trim() : "";
  if (validIds.has(defaultModel)) {
    return defaultModel;
  }

  return models[0].id;
}

function presetRange(preset, today) {
  const key = RANGE_PRESET_LABELS[preset] ? preset : "3m";
  const { start, end } = getPresetDateRange(key, today);
  return { mode: "range", preset: key, start, end, label: RANGE_PRESET_LABELS[key] };
}

function monthSpan(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, "0")}` };
}

function formatMonthLabel(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  if (!year || !monthNumber) {
    return month;
  }
  return new Intl.DateTimeFormat("en", { month: "short", year: "numeric" }).format(
    new Date(year, monthNumber - 1, 1),
  );
}
