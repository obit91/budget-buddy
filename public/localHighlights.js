import { escapeHtml } from "./html.js";

const TYPE_META = {
  sink: { label: "Spending sink", className: "sink" },
  merchant: { label: "Merchant", className: "merchant" },
  trend: { label: "Trend", className: "trend" },
  saving: { label: "Saving", className: "saving" },
  mix: { label: "Mix", className: "mix" },
};

const DEFAULT_META = { label: "Highlight", className: "mix" };

export function localHighlightCardMarkup(insight, options = {}) {
  const source = insight && typeof insight === "object" ? insight : {};
  const meta = highlightTypeMeta(source.type);
  const title = textOrFallback(source.title, "Cash-flow highlight");
  const body = textOrFallback(source.body, "Review this locally computed cash-flow pattern after your next sync.");
  const amountMarkup = localHighlightAmountMarkup(source.amount, options.formatCurrency);

  return `
    <article class="local-highlight local-highlight--${meta.className}" role="listitem">
      <div class="local-highlight__meta">
        <span class="local-highlight__type">${escapeHtml(meta.label)}</span>
        ${amountMarkup}
      </div>
      <h3 class="local-highlight__title">${escapeHtml(title)}</h3>
      <p class="local-highlight__body">${escapeHtml(body)}</p>
    </article>
  `;
}

export function localHighlightsMarkup(insights, options = {}) {
  const highlights = Array.isArray(insights)
    ? insights.filter((insight) => insight && typeof insight === "object")
    : [];

  if (highlights.length === 0) {
    return `
      <div class="local-highlights__empty" role="status">
        <strong>No highlights yet</strong>
        <p>Sync your cash flow to see locally computed highlights here.</p>
      </div>
    `;
  }

  return `
    <div class="local-highlights__list" role="list">
      ${highlights.map((insight) => localHighlightCardMarkup(insight, options)).join("")}
    </div>
  `;
}

export function renderLocalHighlights(container, insights, options = {}) {
  if (!container) {
    return;
  }

  container.innerHTML = localHighlightsMarkup(insights, options);
}

function localHighlightAmountMarkup(amount, formatCurrency) {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount)) {
    return "";
  }

  const formatter = typeof formatCurrency === "function" ? formatCurrency : (value) => String(value);
  const tone = numericAmount < 0 ? "negative" : numericAmount > 0 ? "positive" : "neutral";

  return `<span class="local-highlight__amount local-highlight__amount--${tone}">${escapeHtml(
    formatter(numericAmount),
  )}</span>`;
}

function textOrFallback(value, fallback) {
  const text = typeof value === "string" ? value.trim() : "";
  return text || fallback;
}

function highlightTypeMeta(type) {
  return Object.prototype.hasOwnProperty.call(TYPE_META, type) ? TYPE_META[type] : DEFAULT_META;
}
