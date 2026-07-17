import { applyTransactionFilters, getTransactionCategories } from "./transactionFilters.js";

const shekel = new Intl.NumberFormat("he-IL", {
  style: "currency",
  currency: "ILS",
  maximumFractionDigits: 0,
});

let dashboard = {
  transactions: [],
  cache: { months: [] },
};

const elements = {
  syncState: document.querySelector("#syncState"),
  cacheStatus: document.querySelector("#cacheStatus"),
  totalIncome: document.querySelector("#totalIncome"),
  totalExpenses: document.querySelector("#totalExpenses"),
  netCashflow: document.querySelector("#netCashflow"),
  monthCount: document.querySelector("#monthCount"),
  insights: document.querySelector("#insights"),
  categories: document.querySelector("#categories"),
  merchants: document.querySelector("#merchants"),
  transactions: document.querySelector("#transactions"),
  transactionCount: document.querySelector("#transactionCount"),
  monthFilter: document.querySelector("#monthFilter"),
  searchFilter: document.querySelector("#searchFilter"),
  typeFilter: document.querySelector("#typeFilter"),
  actualTypeFilter: document.querySelector("#actualTypeFilter"),
  categoryFilter: document.querySelector("#categoryFilter"),
  minAmountFilter: document.querySelector("#minAmountFilter"),
  maxAmountFilter: document.querySelector("#maxAmountFilter"),
  clearFiltersButton: document.querySelector("#clearFiltersButton"),
  refreshButton: document.querySelector("#refreshButton"),
  olderButton: document.querySelector("#olderButton"),
  resetButton: document.querySelector("#resetButton"),
};

elements.refreshButton.addEventListener("click", () => sync("recent", 2));
elements.olderButton.addEventListener("click", () => sync("older", 3));
elements.resetButton.addEventListener("click", () => {
  if (confirm("Hard reset deletes the local cache and reloads the latest 6 months. Continue?")) {
    sync("reset", 6);
  }
});
elements.monthFilter.addEventListener("change", renderTransactions);
elements.searchFilter.addEventListener("input", renderTransactions);
elements.typeFilter.addEventListener("change", renderTransactions);
elements.actualTypeFilter.addEventListener("change", renderTransactions);
elements.categoryFilter.addEventListener("change", renderTransactions);
elements.minAmountFilter.addEventListener("input", renderTransactions);
elements.maxAmountFilter.addEventListener("input", renderTransactions);
elements.clearFiltersButton.addEventListener("click", clearTransactionFilters);

await refresh();
setInterval(refreshStatus, 3000);

async function refresh() {
  const [status, nextDashboard] = await Promise.all([
    fetchJson("/api/status"),
    fetchJson("/api/dashboard"),
  ]);

  dashboard = nextDashboard;
  renderStatus(status);
  renderDashboard();
}

async function refreshStatus() {
  const status = await fetchJson("/api/status");
  renderStatus(status);

  if (!status.sync.running) {
    const nextDashboard = await fetchJson("/api/dashboard");
    dashboard = nextDashboard;
    renderDashboard();
  }
}

async function sync(mode, months) {
  setButtonsDisabled(true);

  try {
    await fetchJson("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, months }),
    });
    await refresh();
  } catch (error) {
    elements.syncState.textContent = "Sync failed";
    elements.syncState.className = "pill error";
    elements.cacheStatus.textContent = error.message;
  } finally {
    setButtonsDisabled(false);
  }
}

function renderStatus(status) {
  if (status.sync.error) {
    elements.syncState.textContent = "Needs attention";
    elements.syncState.className = "pill error";
    elements.cacheStatus.textContent = status.hasRiseUpPat
      ? status.sync.error
      : "RISEUP_PAT is missing. Run node scripts/setup-riseup-pat.js (see README), then restart.";
    return;
  }

  if (status.sync.running) {
    elements.syncState.textContent = `Syncing ${status.sync.mode}`;
    elements.syncState.className = "pill";
    elements.cacheStatus.textContent = "Fetching data through RiseUp MCP into local cache.";
    return;
  }

  elements.syncState.textContent = "Ready";
  elements.syncState.className = "pill ok";
  elements.cacheStatus.textContent = status.cache.updatedAt
    ? `Updated ${new Date(status.cache.updatedAt).toLocaleString()} · ${status.cache.months.length} months`
    : "No cached data yet. Initial sync will load 6 months.";
}

function renderDashboard() {
  elements.totalIncome.textContent = shekel.format(dashboard.summary.totalIncome);
  elements.totalExpenses.textContent = shekel.format(dashboard.summary.totalExpenses);
  elements.netCashflow.textContent = shekel.format(dashboard.summary.netCashflow);
  elements.monthCount.textContent = dashboard.cache.monthCount;

  renderInsights();
  renderRankList(elements.categories, dashboard.categories);
  renderRankList(elements.merchants, dashboard.merchants);
  renderMonthFilter();
  renderCategoryFilter();
  renderTransactions();
}

function renderInsights() {
  elements.insights.innerHTML = "";

  if (dashboard.insights.length === 0) {
    elements.insights.innerHTML = `<div class="insight"><strong>No insights yet</strong><p>Sync RiseUp data to see spending patterns.</p></div>`;
    return;
  }

  for (const insight of dashboard.insights) {
    const article = document.createElement("article");
    article.className = "insight";
    article.innerHTML = `
      <strong>${escapeHtml(insight.title)}</strong>
      <p>${escapeHtml(insight.body)}</p>
    `;
    elements.insights.append(article);
  }
}

function renderRankList(container, rows) {
  container.innerHTML = "";

  if (rows.length === 0) {
    container.innerHTML = `<p>No data yet.</p>`;
    return;
  }

  for (const row of rows) {
    const item = document.createElement("div");
    item.className = "rank-item";
    item.innerHTML = `
      <span>${escapeHtml(row.name)} · ${row.count} transactions</span>
      <strong>${shekel.format(row.total)}</strong>
    `;
    container.append(item);
  }
}

function renderMonthFilter() {
  const selected = elements.monthFilter.value;
  elements.monthFilter.innerHTML = `<option value="">All months</option>`;

  for (const month of dashboard.cache.months) {
    const option = document.createElement("option");
    option.value = month;
    option.textContent = month;
    elements.monthFilter.append(option);
  }

  elements.monthFilter.value = dashboard.cache.months.includes(selected) ? selected : "";
}

function renderCategoryFilter() {
  const selected = elements.categoryFilter.value;
  const categories = getTransactionCategories(dashboard.transactions);
  elements.categoryFilter.innerHTML = `<option value="">All categories</option>`;

  for (const category of categories) {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    elements.categoryFilter.append(option);
  }

  elements.categoryFilter.value = categories.includes(selected) ? selected : "";
}

function renderTransactions() {
  const transactions = applyTransactionFilters(dashboard.transactions, {
    month: elements.monthFilter.value,
    query: elements.searchFilter.value,
    type: elements.typeFilter.value,
    actualType: elements.actualTypeFilter.value,
    category: elements.categoryFilter.value,
    minAmount: elements.minAmountFilter.value,
    maxAmount: elements.maxAmountFilter.value,
  });

  const visibleTransactions = transactions.slice(0, 500);
  elements.transactionCount.textContent =
    visibleTransactions.length < transactions.length
      ? `Showing ${visibleTransactions.length} of ${transactions.length} matching transactions (${dashboard.transactions.length} total)`
      : `${transactions.length} of ${dashboard.transactions.length} transactions`;
  elements.transactions.innerHTML = "";

  for (const transaction of visibleTransactions) {
    const row = document.createElement("tr");
    const amountClass = transaction.isIncome ? "income" : "expense";
    const sign = transaction.isIncome ? "" : "-";
    row.innerHTML = `
      <td>${escapeHtml(transaction.transactionDate)}</td>
      <td>${escapeHtml(transaction.businessName)}</td>
      <td>${escapeHtml(transaction.categoryLabel)}</td>
      <td>${escapeHtml(transaction.actualType || "variable")}</td>
      <td class="amount ${amountClass}">${sign}${shekel.format(transaction.amount)}</td>
    `;
    elements.transactions.append(row);
  }
}

function clearTransactionFilters() {
  elements.monthFilter.value = "";
  elements.searchFilter.value = "";
  elements.typeFilter.value = "";
  elements.actualTypeFilter.value = "";
  elements.categoryFilter.value = "";
  elements.minAmountFilter.value = "";
  elements.maxAmountFilter.value = "";
  renderTransactions();
}

function setButtonsDisabled(disabled) {
  elements.refreshButton.disabled = disabled;
  elements.olderButton.disabled = disabled;
  elements.resetButton.disabled = disabled;
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const json = await response.json();

  if (!response.ok) {
    throw new Error(json.error || "Request failed.");
  }

  return json;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
