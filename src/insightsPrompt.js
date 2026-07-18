// Prompt construction + tolerant response parsing for one-click AI insights.
//
// This module is the "analytical quality layer" of the AI-insights feature. It
// owns two pure, network-free functions used by the agent runner:
//   1. buildInsightsPrompt(context) -> string
//        Turns an aggregates-only, range-scoped financial context (built by the
//        backend, exclusions already applied) into a grounded, ILS/Hebrew-aware
//        prompt that instructs any general agent to emit STRICT JSON insights.
//   2. parseInsightsResponse(raw) -> { insights, raw }
//        Tolerantly extracts + normalizes the agent's stdout, with a plain-text
//        fallback. Never throws on bad agent output.

// Upper bound on agent stdout we will inspect (mirrors the runner's ~1MB cap).
const MAX_RAW_LENGTH = 1_000_000;
// Bounded number of insights we keep / ask for.
const MAX_INSIGHTS = 6;
const MIN_INSIGHTS = 3;
// Defensive caps so a single card can't be unbounded.
const MAX_TITLE_LENGTH = 200;
const MAX_BODY_LENGTH = 2000;

const VALID_SEVERITIES = new Set(["info", "watch", "alert"]);

const ilsFormatter = new Intl.NumberFormat("he-IL", {
  style: "currency",
  currency: "ILS",
  maximumFractionDigits: 0,
});

/**
 * Build the analyst prompt from an aggregates-only financial context.
 *
 * The context is consumed exactly as produced by the backend
 * (buildInsightsContext); figures already honor exclusions and credit-card
 * payment removal, so the prompt tells the agent NOT to re-derive them.
 *
 * @param {object} context
 * @returns {string}
 */
export function buildInsightsPrompt(context) {
  const data = normalizeContext(context);
  const { range, summary } = data;

  const rangeLabel = range.label || `${range.start} → ${range.end}`;
  const keyFigures = [
    `- Date range: ${range.start} to ${range.end} (${rangeLabel}).`,
    `- Total income: ${formatILS(summary.totalIncome)} (${numberOrNa(summary.totalIncome)}).`,
    `- Total expenses: ${formatILS(summary.totalExpenses)} (${numberOrNa(summary.totalExpenses)}).`,
    `- Net cashflow: ${formatILS(summary.netCashflow)} (${numberOrNa(summary.netCashflow)}).`,
    `- Transactions analyzed: ${numberOrNa(summary.transactionCount)}.`,
    `- Top expense category: ${describeNamed(summary.topCategory)}.`,
    `- Top merchant: ${describeNamed(summary.topMerchant)}.`,
  ].join("\n");

  return `You are a careful personal cash-flow analyst reviewing ONE person's money \
movements for the date range ${range.start} to ${range.end} (${rangeLabel}). All \
amounts are in Israeli New Shekels (ILS, ₪). Merchant and category names may be in \
Hebrew — preserve them exactly as given; do not translate or transliterate them.

Your job is to surface the few most decision-useful OBSERVATIONS a person could \
verify against their own transactions. Prioritise, in rough order of usefulness:
- Net direction / savings rate (netCashflow relative to totalIncome for the range).
- Spending concentration (a category or merchant taking a large share of expenses).
- Trends over time across the monthly income/expense series.
- Envelopes that went over their planned budget.
Skip filler; only report what the numbers below actually support.

STRICT GROUNDING RULES (do not violate):
- Use ONLY the numbers provided in the DATA block below. Do not invent, estimate, \
or import any figure that is not present in the data.
- Every insight body must cite the specific ILS amounts, counts, months, or \
percentages it is based on, computed only from the given numbers.
- The figures are already net of excluded transactions and credit-card payments — \
treat them as final; do NOT re-derive or adjust them.
- If the data is too sparse to support an observation, return fewer insights \
rather than guessing.
- These are neutral observations, NOT financial advice, recommendations, or \
predictions. Describe what happened; never tell the person what they "should" do.

KEY FIGURES (for reference; the authoritative values are in the DATA block):
${keyFigures}

OUTPUT FORMAT — return STRICT JSON only. No prose, no explanation, no markdown \
code fences, nothing before or after the JSON. Emit a single object matching \
exactly this schema:

{
  "insights": [
    {
      "title": "short label (a few words)",
      "body": "1-2 sentences citing the actual ILS amounts / counts / months",
      "amount": 1234,            // OPTIONAL: a single key ILS figure for this insight
      "severity": "info"          // OPTIONAL: one of "info" | "watch" | "alert"
    }
  ]
}

Constraints:
- Return between ${MIN_INSIGHTS} and ${MAX_INSIGHTS} insights, most useful first.
- "title" and "body" are REQUIRED strings on every insight; keep titles short.
- "amount" (when present) must be a plain number in ILS with no currency symbol.
- "severity" (when present) must be exactly one of: "info" (neutral observation), \
"watch" (worth monitoring), "alert" (notable, e.g. negative cashflow or a clear \
over-budget). Omit it if unsure.
- Do not wrap the JSON in backticks. Do not add comments in the real output.

DATA (JSON; the only numbers you may use):
${JSON.stringify(data, null, 2)}`;
}

/**
 * Tolerantly parse an agent's raw stdout into normalized insights.
 *
 * Agents often wrap JSON in ```json fences or add stray prose. This strips
 * fences, extracts the first balanced JSON value, parses + normalizes it, and
 * falls back to returning the raw text when nothing usable is found. It never
 * throws on bad agent output.
 *
 * @param {string} raw
 * @returns {{ insights: Array<object>, raw: string }}
 */
export function parseInsightsResponse(raw) {
  if (typeof raw !== "string") {
    return { insights: [], raw: "" };
  }

  const capped = raw.length > MAX_RAW_LENGTH ? raw.slice(0, MAX_RAW_LENGTH) : raw;
  const trimmed = capped.trim();

  if (trimmed === "") {
    return { insights: [], raw: "" };
  }

  const candidate = extractFirstJson(trimmed);
  if (candidate === null) {
    return { insights: [], raw: trimmed };
  }

  let parsed;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return { insights: [], raw: trimmed };
  }

  const rawInsights = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.insights)
      ? parsed.insights
      : null;

  if (!Array.isArray(rawInsights)) {
    return { insights: [], raw: trimmed };
  }

  const insights = normalizeInsights(rawInsights);
  return { insights, raw: trimmed };
}

function normalizeInsights(items) {
  const normalized = [];

  for (const item of items) {
    if (normalized.length >= MAX_INSIGHTS) {
      break;
    }
    const insight = normalizeInsight(item);
    if (insight) {
      normalized.push(insight);
    }
  }

  return normalized;
}

function normalizeInsight(item) {
  if (!item || typeof item !== "object") {
    return null;
  }

  const title = clampString(coerceToString(item.title), MAX_TITLE_LENGTH);
  const body = clampString(coerceToString(item.body), MAX_BODY_LENGTH);

  // Both title and body are required to render a card; drop otherwise.
  if (!title || !body) {
    return null;
  }

  const insight = { title, body };

  const amount = coerceFiniteNumber(item.amount);
  if (amount !== null) {
    insight.amount = amount;
  }

  if (typeof item.severity === "string") {
    const severity = item.severity.trim().toLowerCase();
    if (VALID_SEVERITIES.has(severity)) {
      insight.severity = severity;
    }
  }

  return insight;
}

function extractFirstJson(text) {
  const objectStart = text.indexOf("{");
  const arrayStart = text.indexOf("[");

  let start = -1;
  if (objectStart === -1) {
    start = arrayStart;
  } else if (arrayStart === -1) {
    start = objectStart;
  } else {
    start = Math.min(objectStart, arrayStart);
  }

  if (start === -1) {
    return null;
  }

  const open = text[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < text.length; index += 1) {
    const char = text[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
    } else if (char === open) {
      depth += 1;
    } else if (char === close) {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, index + 1);
      }
    }
  }

  return null;
}

function normalizeContext(context) {
  const source = context && typeof context === "object" ? context : {};
  const range = source.range && typeof source.range === "object" ? source.range : {};
  const summary = source.summary && typeof source.summary === "object" ? source.summary : {};

  return {
    range: {
      start: coerceToString(range.start),
      end: coerceToString(range.end),
      label: coerceToString(range.label),
    },
    currency: coerceToString(source.currency) || "ILS",
    summary: {
      totalIncome: numeric(summary.totalIncome),
      totalExpenses: numeric(summary.totalExpenses),
      netCashflow: numeric(summary.netCashflow),
      transactionCount: numeric(summary.transactionCount),
      topCategory: normalizeNamed(summary.topCategory),
      topMerchant: normalizeNamed(summary.topMerchant),
    },
    categories: normalizeNamedList(source.categories),
    merchants: normalizeNamedList(source.merchants),
    monthly: normalizeMonthlyList(source.monthly),
    envelopesOverBudget: normalizeEnvelopeList(source.envelopesOverBudget),
  };
}

function normalizeNamedList(list) {
  if (!Array.isArray(list)) {
    return [];
  }
  return list
    .map((item) => normalizeNamed(item))
    .filter((item) => item !== null);
}

function normalizeNamed(item) {
  if (item === null || item === undefined) {
    return null;
  }
  if (typeof item === "string") {
    return { name: item, total: null, count: null };
  }
  if (typeof item !== "object") {
    return null;
  }
  return {
    name: coerceToString(item.name),
    total: numeric(item.total),
    count: numeric(item.count),
  };
}

function normalizeMonthlyList(list) {
  if (!Array.isArray(list)) {
    return [];
  }
  return list
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      month: coerceToString(item.month),
      income: numeric(item.income),
      expenses: numeric(item.expenses),
    }));
}

function normalizeEnvelopeList(list) {
  if (!Array.isArray(list)) {
    return [];
  }
  return list
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      name: coerceToString(item.name),
      planned: numeric(item.planned),
      actual: numeric(item.actual),
      overBy: numeric(item.overBy),
      month: coerceToString(item.month),
    }));
}

function describeNamed(named) {
  if (!named || !named.name) {
    return "none";
  }
  if (Number.isFinite(named.total)) {
    return `${named.name} (${formatILS(named.total)})`;
  }
  return named.name;
}

function formatILS(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return "n/a";
  }
  return ilsFormatter.format(num);
}

function numberOrNa(value) {
  return Number.isFinite(value) ? String(value) : "n/a";
}

function numeric(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function coerceFiniteNumber(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function coerceToString(value) {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string") {
    return value.trim();
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}

function clampString(value, maxLength) {
  if (value.length <= maxLength) {
    return value;
  }
  return value.slice(0, maxLength).trim();
}
