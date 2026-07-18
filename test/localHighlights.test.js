import test from "node:test";
import assert from "node:assert/strict";
import {
  localHighlightCardMarkup,
  localHighlightsMarkup,
  renderLocalHighlights,
} from "../public/localHighlights.js";
import { escapeHtml } from "../public/html.js";

const formatCurrency = (amount) => `ILS ${amount}`;
const shekel = new Intl.NumberFormat("he-IL", {
  style: "currency",
  currency: "ILS",
  maximumFractionDigits: 0,
});

test("localHighlightCardMarkup renders escaped title, body, type, and formatted amount", () => {
  const markup = localHighlightCardMarkup(
    {
      type: "merchant",
      title: "Wolt <script>",
      body: "Spending at A&B \"Market\"",
      amount: -245,
    },
    { formatCurrency },
  );

  assert.match(markup, /local-highlight--merchant/);
  assert.match(markup, /Merchant/);
  assert.match(markup, /Wolt &lt;script&gt;/);
  assert.match(markup, /Spending at A&amp;B &quot;Market&quot;/);
  assert.match(markup, /local-highlight__amount--negative/);
  assert.match(markup, /ILS -245/);
  assert.doesNotMatch(markup, /<script>/);
});

test("localHighlightCardMarkup escapes merchant and category text that looks like HTML", () => {
  const title = 'Dining <script>alert("x")</script>';
  const body = 'Spent at "><img onerror=\'alert(1)\'> & Sons';
  const markup = localHighlightCardMarkup(
    { type: "merchant", title, body, amount: -245 },
    { formatCurrency },
  );

  assert.ok(markup.includes(escapeHtml(title)));
  assert.ok(markup.includes(escapeHtml(body)));
  assert.equal(markup.includes(title), false);
  assert.equal(markup.includes(body), false);
  assert.doesNotMatch(markup, /<script/i);
  assert.doesNotMatch(markup, /<img/i);
});

test("escapeHtml escapes all HTML-significant characters", () => {
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#039;");
  assert.equal(escapeHtml(0), "0");
});

test("localHighlightCardMarkup falls back safely for malformed fields", () => {
  const missingFields = localHighlightCardMarkup({}, { formatCurrency });
  assert.match(missingFields, /local-highlight--mix/);
  assert.match(missingFields, /Highlight/);
  assert.match(missingFields, /Cash-flow highlight/);
  assert.match(missingFields, /Review this locally computed cash-flow pattern/);
  assert.doesNotMatch(missingFields, /local-highlight__amount/);

  const unknownType = localHighlightCardMarkup(
    {
      type: "__proto__",
      title: "   ",
      body: "",
      amount: "not a number",
    },
    { formatCurrency },
  );
  assert.match(unknownType, /local-highlight--mix/);
  assert.match(unknownType, /Highlight/);
  assert.match(unknownType, /Cash-flow highlight/);
  assert.doesNotMatch(unknownType, /local-highlight__amount/);

  const absentType = localHighlightCardMarkup(
    {
      title: "Usable title",
      body: "Usable body",
      amount: 0,
    },
    { formatCurrency },
  );
  assert.match(absentType, /local-highlight--mix/);
  assert.match(absentType, /local-highlight__amount--neutral/);
  assert.match(absentType, /ILS 0/);
});

test("localHighlightsMarkup renders a friendly empty state for empty and invalid inputs", () => {
  for (const input of [[], null, undefined, "not an array", 42, { length: 1 }, ["not an object", null]]) {
    let markup = "";
    assert.doesNotThrow(() => {
      markup = localHighlightsMarkup(input, { formatCurrency });
    });
    assert.match(markup, /No highlights yet/);
    assert.match(markup, /Sync your cash flow/);
    assert.doesNotMatch(markup, /role="listitem"/);
  }
});

test("localHighlightsMarkup renders valid highlights as a semantic list", () => {
  const markup = localHighlightsMarkup(
    [
      { type: "saving", title: "Lower dining", body: "Dining eased this month.", amount: 125 },
      null,
    ],
    { formatCurrency },
  );

  assert.match(markup, /role="list"/);
  assert.match(markup, /role="listitem"/);
  assert.match(markup, /local-highlight--saving/);
  assert.match(markup, /local-highlight__amount--positive/);
  assert.match(markup, /ILS 125/);
  assert.doesNotMatch(markup, /No highlights yet/);
});

test("localHighlightCardMarkup formats negative, zero, and large amounts like the app currency formatter", () => {
  for (const [amount, tone] of [
    [-1234, "negative"],
    [0, "neutral"],
    [1234567, "positive"],
  ]) {
    const markup = localHighlightCardMarkup(
      { type: "mix", title: "Amount check", body: "Currency rendering", amount },
      { formatCurrency: (value) => shekel.format(value) },
    );

    assert.match(markup, new RegExp(`local-highlight__amount--${tone}`));
    assert.ok(markup.includes(escapeHtml(shekel.format(amount))));
  }
});

test("localHighlightCardMarkup supports every local highlight type", () => {
  for (const [type, label] of [
    ["sink", "Spending sink"],
    ["merchant", "Merchant"],
    ["trend", "Trend"],
    ["saving", "Saving"],
    ["mix", "Mix"],
  ]) {
    let markup = "";
    assert.doesNotThrow(() => {
      markup = localHighlightCardMarkup(
        { type, title: `${label} title`, body: `${label} body`, amount: 1 },
        { formatCurrency },
      );
    });
    assert.match(markup, new RegExp(`local-highlight--${type}`));
    assert.match(markup, new RegExp(escapeHtml(label)));
  }
});

test("renderLocalHighlights replaces prior content on repeated renders and tolerates a missing container", () => {
  const container = { innerHTML: "<p>stale content</p>" };

  renderLocalHighlights(
    container,
    [{ type: "trend", title: "Old highlight", body: "Cash flow was up.", amount: 300 }],
    { formatCurrency },
  );
  renderLocalHighlights(
    container,
    [{ type: "saving", title: "New highlight", body: "Cash flow is up.", amount: 500 }],
    { formatCurrency },
  );
  const rerendered = container.innerHTML;
  renderLocalHighlights(
    container,
    [{ type: "saving", title: "New highlight", body: "Cash flow is up.", amount: 500 }],
    { formatCurrency },
  );
  renderLocalHighlights(null, [], { formatCurrency });

  assert.equal(container.innerHTML, rerendered);
  assert.match(container.innerHTML, /New highlight/);
  assert.match(container.innerHTML, /ILS 500/);
  assert.doesNotMatch(container.innerHTML, /stale content/);
  assert.doesNotMatch(container.innerHTML, /Old highlight/);

  renderLocalHighlights(container, [], { formatCurrency });
  assert.match(container.innerHTML, /No highlights yet/);
  assert.doesNotMatch(container.innerHTML, /New highlight/);
});
