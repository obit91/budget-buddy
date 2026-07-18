// Server-side date-range resolver/validator for AI insights.
//
// The frontend sends the Transactions page's current date selection. This module
// resolves it to a concrete { start, end, label } (inclusive YYYY-MM-DD) and
// validates it, mirroring the preset semantics of public/transactionFilters.js
// (getPresetDateRange). It is intentionally a server-side equivalent so src/
// stays self-contained and every incoming range is re-validated here.
//
// Accepted inputs:
//   - undefined / null                     -> default: last 3 months ("3m")
//   - { mode: "range", preset }            -> preset span (default "3m")
//   - { mode: "custom", start, end }       -> explicit inclusive span
//   - { mode: "month", month: "YYYY-MM" }  -> whole-month span
//   - { start, end }                       -> pre-resolved span (frontend already
//                                             resolved via its own helpers)
// A { mode:"range", start, end } payload (Danny's contract shape) honors the
// explicit dates. Invalid input throws an Error with code "INVALID_RANGE".

const MAX_SPAN_MONTHS = 24;

const VALID_PRESETS = new Set(["1d", "1w", "1m", "3m", "6m", "12m"]);

/**
 * Resolve + validate a requested range into { start, end, label }.
 *
 * @param {object|null|undefined} input
 * @param {Date} [today]
 * @returns {{ start: string, end: string, label: string }}
 */
export function resolveInsightsRange(input, today = new Date()) {
  if (input === undefined || input === null) {
    return defaultRange(today);
  }

  if (typeof input !== "object" || Array.isArray(input)) {
    throw invalidRange();
  }

  const mode = typeof input.mode === "string" ? input.mode : null;

  if (mode === "month") {
    return resolveMonth(input.month);
  }

  if (mode === "custom") {
    return resolveExplicit(input.start, input.end, input.label);
  }

  if (mode === "range") {
    // The frontend resolves presets client-side and forwards start/end; honor
    // those when present, otherwise resolve the preset ourselves.
    if (hasBothDates(input)) {
      return resolveExplicit(input.start, input.end, input.label);
    }
    return resolvePreset(input.preset, today, input.label);
  }

  // No explicit mode: accept a pre-resolved span, then a bare preset/month.
  if (hasBothDates(input)) {
    return resolveExplicit(input.start, input.end, input.label);
  }
  if (typeof input.preset === "string") {
    return resolvePreset(input.preset, today, input.label);
  }
  if (typeof input.month === "string") {
    return resolveMonth(input.month);
  }

  return defaultRange(today);
}

function defaultRange(today) {
  const { start, end } = getPresetDateRange("3m", today);
  return finalize(start, end, presetLabel("3m"));
}

function resolvePreset(preset, today, label) {
  const key = typeof preset === "string" && preset.trim() !== "" ? preset.trim() : "3m";
  // "custom" is only meaningful with explicit start/end; without them it's invalid.
  if (key === "custom") {
    throw invalidRange();
  }
  const resolvedKey = VALID_PRESETS.has(key) ? key : "3m";
  const { start, end } = getPresetDateRange(resolvedKey, today);
  return finalize(start, end, label || presetLabel(resolvedKey));
}

function resolveMonth(month) {
  if (typeof month !== "string" || !/^\d{4}-\d{2}$/.test(month)) {
    throw invalidRange();
  }
  const [year, monthIndex] = month.split("-").map(Number);
  if (monthIndex < 1 || monthIndex > 12) {
    throw invalidRange();
  }
  const startDate = new Date(year, monthIndex - 1, 1);
  const endDate = new Date(year, monthIndex, 0); // day 0 of next month = last day.
  return finalize(dateKey(startDate), dateKey(endDate), month);
}

function resolveExplicit(start, end, label) {
  const startKey = normalizeIsoDate(start);
  const endKey = normalizeIsoDate(end);
  if (!startKey || !endKey || startKey > endKey) {
    throw invalidRange();
  }
  return finalize(startKey, endKey, label);
}

function hasBothDates(input) {
  return (
    (typeof input.start === "string" && input.start.trim() !== "") &&
    (typeof input.end === "string" && input.end.trim() !== "")
  );
}

// Clamp the span to at most MAX_SPAN_MONTHS by moving the start forward, so a
// huge custom range can't bloat the payload we send to the agent.
function finalize(start, end, label) {
  const endDate = parseKey(end);
  const earliestStart = new Date(
    endDate.getFullYear(),
    endDate.getMonth() - MAX_SPAN_MONTHS,
    endDate.getDate(),
  );

  let finalStart = start;
  if (parseKey(start) < earliestStart) {
    finalStart = dateKey(earliestStart);
  }

  const resolvedLabel =
    typeof label === "string" && label.trim() !== ""
      ? label.trim()
      : `${finalStart} → ${end}`;

  return { start: finalStart, end, label: resolvedLabel };
}

// Server-side mirror of public/transactionFilters.js getPresetDateRange.
function getPresetDateRange(preset, today) {
  const end = dateKey(today);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  switch (preset) {
    case "1d":
      start.setDate(start.getDate() - 1);
      break;
    case "1w":
      start.setDate(start.getDate() - 7);
      break;
    case "1m":
      start.setMonth(start.getMonth() - 1);
      break;
    case "6m":
      start.setMonth(start.getMonth() - 6);
      break;
    case "12m":
      start.setMonth(start.getMonth() - 12);
      break;
    case "3m":
    default:
      start.setMonth(start.getMonth() - 3);
      break;
  }

  return { start: dateKey(start), end };
}

function presetLabel(preset) {
  switch (preset) {
    case "1d":
      return "1 day back";
    case "1w":
      return "1 week back";
    case "1m":
      return "1 month back";
    case "6m":
      return "6 months back";
    case "12m":
      return "12 months back";
    case "3m":
    default:
      return "3 months back";
  }
}

function normalizeIsoDate(value) {
  if (typeof value !== "string") {
    return null;
  }
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    return null;
  }
  const [, year, month, day] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  if (
    date.getFullYear() !== Number(year) ||
    date.getMonth() !== Number(month) - 1 ||
    date.getDate() !== Number(day)
  ) {
    return null;
  }
  return `${year}-${month}-${day}`;
}

function parseKey(key) {
  const [year, month, day] = String(key).split("-").map(Number);
  return new Date(year, month - 1, day);
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

function invalidRange() {
  const error = new Error("The requested date range is not valid.");
  error.code = "INVALID_RANGE";
  error.statusCode = 400;
  return error;
}
