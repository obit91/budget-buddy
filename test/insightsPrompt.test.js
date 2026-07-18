import test from "node:test";
import assert from "node:assert/strict";
import { buildInsightsPrompt, parseInsightsResponse } from "../src/insightsPrompt.js";

const sampleContext = {
  range: { start: "2026-04-18", end: "2026-07-18", label: "3 months back" },
  currency: "ILS",
  summary: {
    totalIncome: 42000,
    totalExpenses: 31500,
    netCashflow: 10500,
    transactionCount: 187,
    topCategory: { name: "מזון", total: 8200, count: 54 },
    topMerchant: { name: "שופרסל", total: 3100, count: 21 },
  },
  categories: [
    { name: "מזון", total: 8200, count: 54 },
    { name: "Dining", total: 4300, count: 30 },
  ],
  merchants: [{ name: "שופרסל", total: 3100, count: 21 }],
  monthly: [
    { month: "2026-05", income: 14000, expenses: 9800 },
    { month: "2026-06", income: 14000, expenses: 11200 },
  ],
  envelopesOverBudget: [
    { name: "Groceries", planned: 2000, actual: 2600, overBy: 600, month: "2026-06" },
  ],
};

test("buildInsightsPrompt includes range, key totals, strict-JSON and no-advice framing", () => {
  const prompt = buildInsightsPrompt(sampleContext);

  // Range is present.
  assert.match(prompt, /2026-04-18/);
  assert.match(prompt, /2026-07-18/);
  assert.match(prompt, /3 months back/);

  // Key totals appear as raw numbers.
  assert.match(prompt, /42000/);
  assert.match(prompt, /31500/);
  assert.match(prompt, /10500/);
  assert.match(prompt, /187/);

  // Strict-JSON instruction and schema.
  assert.match(prompt, /STRICT JSON only/i);
  assert.match(prompt, /"insights"/);
  assert.match(prompt, /"severity"/);

  // ILS awareness and the "not financial advice" framing.
  assert.match(prompt, /ILS/);
  assert.match(prompt, /not financial advice/i);

  // Bounded number of insights is requested.
  assert.match(prompt, /between 3 and 6 insights/i);

  // Hebrew merchant/category names survive into the embedded data.
  assert.match(prompt, /מזון/);
  assert.match(prompt, /שופרסל/);
});

test("buildInsightsPrompt does not throw on a sparse/empty context", () => {
  assert.doesNotThrow(() => buildInsightsPrompt({}));
  assert.doesNotThrow(() => buildInsightsPrompt(undefined));
  const prompt = buildInsightsPrompt({});
  assert.match(prompt, /STRICT JSON only/i);
});

test("parseInsightsResponse parses clean JSON", () => {
  const raw = JSON.stringify({
    insights: [
      { title: "Positive cashflow", body: "Net was ₪10,500 over the range.", amount: 10500, severity: "info" },
      { title: "Food concentration", body: "מזון was ₪8,200 of expenses." },
    ],
  });

  const result = parseInsightsResponse(raw);
  assert.equal(result.insights.length, 2);
  assert.equal(result.insights[0].title, "Positive cashflow");
  assert.equal(result.insights[0].amount, 10500);
  assert.equal(result.insights[0].severity, "info");
  assert.equal(result.insights[1].title, "Food concentration");
  assert.equal(result.raw, raw);
});

test("parseInsightsResponse strips ```json code fences", () => {
  const raw = "```json\n" + JSON.stringify({ insights: [{ title: "T", body: "B" }] }) + "\n```";
  const result = parseInsightsResponse(raw);
  assert.equal(result.insights.length, 1);
  assert.equal(result.insights[0].title, "T");
  assert.equal(result.insights[0].body, "B");
});

test("parseInsightsResponse ignores leading and trailing prose", () => {
  const raw =
    "Sure! Here are your insights:\n" +
    JSON.stringify({ insights: [{ title: "Trend", body: "Expenses rose." }] }) +
    "\nLet me know if you need more.";
  const result = parseInsightsResponse(raw);
  assert.equal(result.insights.length, 1);
  assert.equal(result.insights[0].title, "Trend");
});

test("parseInsightsResponse accepts a top-level insights array", () => {
  const raw = JSON.stringify([{ title: "A", body: "one" }, { title: "B", body: "two" }]);
  const result = parseInsightsResponse(raw);
  assert.equal(result.insights.length, 2);
});

test("parseInsightsResponse falls back to raw text on malformed JSON", () => {
  const raw = "I could not analyze this: {oops not json";
  const result = parseInsightsResponse(raw);
  assert.deepEqual(result.insights, []);
  assert.equal(result.raw, raw);
});

test("parseInsightsResponse falls back to raw on empty and whitespace input", () => {
  assert.deepEqual(parseInsightsResponse(""), { insights: [], raw: "" });
  assert.deepEqual(parseInsightsResponse("   \n\t  "), { insights: [], raw: "" });
});

test("parseInsightsResponse returns empty when JSON has no insights array", () => {
  const raw = JSON.stringify({ note: "no insights here" });
  const result = parseInsightsResponse(raw);
  assert.deepEqual(result.insights, []);
  assert.equal(result.raw, raw);
});

test("parseInsightsResponse normalizes severity and amount", () => {
  const raw = JSON.stringify({
    insights: [
      { title: "Valid alert", body: "b", severity: "ALERT", amount: "1234" },
      { title: "Bad severity", body: "b", severity: "critical" },
      { title: "Bad amount", body: "b", amount: "not-a-number" },
      { title: "Infinite amount", body: "b", amount: "Infinity" },
      { title: "Numeric amount", body: "b", amount: 987.5 },
    ],
  });

  const result = parseInsightsResponse(raw);
  assert.equal(result.insights.length, 5);

  assert.equal(result.insights[0].severity, "alert");
  assert.equal(result.insights[0].amount, 1234);

  assert.equal("severity" in result.insights[1], false);

  assert.equal("amount" in result.insights[2], false);
  assert.equal("amount" in result.insights[3], false);

  assert.equal(result.insights[4].amount, 987.5);
});

test("parseInsightsResponse coerces titles/bodies and drops incomplete items", () => {
  const raw = JSON.stringify({
    insights: [
      { title: 42, body: true },
      { title: "Missing body" },
      { body: "Missing title" },
      { title: "  ", body: "blank title" },
      null,
      "not an object",
      { title: "Good", body: "kept" },
    ],
  });

  const result = parseInsightsResponse(raw);
  assert.equal(result.insights.length, 2);
  assert.deepEqual(result.insights[0], { title: "42", body: "true" });
  assert.deepEqual(result.insights[1], { title: "Good", body: "kept" });
});

test("parseInsightsResponse clamps the number of insights", () => {
  const many = Array.from({ length: 20 }, (_, index) => ({
    title: `T${index}`,
    body: `B${index}`,
  }));
  const result = parseInsightsResponse(JSON.stringify({ insights: many }));
  assert.equal(result.insights.length, 6);
  assert.equal(result.insights[0].title, "T0");
  assert.equal(result.insights.at(-1).title, "T5");
});

test("parseInsightsResponse guards against non-string input", () => {
  assert.deepEqual(parseInsightsResponse(undefined), { insights: [], raw: "" });
  assert.deepEqual(parseInsightsResponse(null), { insights: [], raw: "" });
  assert.deepEqual(parseInsightsResponse(1234), { insights: [], raw: "" });
  assert.deepEqual(parseInsightsResponse({ insights: [] }), { insights: [], raw: "" });
  assert.deepEqual(parseInsightsResponse([{ title: "x", body: "y" }]), { insights: [], raw: "" });
});

test("parseInsightsResponse caps oversized input and still extracts JSON", () => {
  const payload = JSON.stringify({ insights: [{ title: "Capped", body: "ok" }] });
  const raw = payload + " " + "x".repeat(2_000_000);
  const result = parseInsightsResponse(raw);
  assert.equal(result.insights.length, 1);
  assert.equal(result.insights[0].title, "Capped");
  assert.ok(result.raw.length <= 1_000_000);
});

test("parseInsightsResponse does not miscount braces inside string values", () => {
  const raw = JSON.stringify({
    insights: [{ title: "Braces", body: "spent on {curly} things } and { more" }],
  });
  const result = parseInsightsResponse(raw);
  assert.equal(result.insights.length, 1);
  assert.equal(result.insights[0].body, "spent on {curly} things } and { more");
});
