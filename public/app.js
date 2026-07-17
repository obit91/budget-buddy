import {
  applyTransactionFilters,
  formatDisplayDateRange,
  getPresetDateRange,
  getTransactionCategories,
  sortTransactions,
} from "./transactionFilters.js";
import { countExclusions, formatExclusionSummary } from "./exclusions.js";

const shekel = new Intl.NumberFormat("he-IL", {
  style: "currency",
  currency: "ILS",
  maximumFractionDigits: 0,
});

let dashboard = {
  transactions: [],
  cache: { months: [] },
};
let transactionSort = { key: "date", direction: "desc" };
let pendingRangePreset = "3m";
let pendingCustomDateRange = "";
const pendingExclusions = new Set();
let toastTimer = null;

const rangePresetLabels = {
  "1d": "1 day back",
  "1w": "1 week back",
  "1m": "1 month back",
  "3m": "3 months back",
  "6m": "6 months back",
  custom: "Custom dates",
};

const elements = {
  syncState: document.querySelector("#syncState"),
  cacheStatus: document.querySelector("#cacheStatus"),
  analysisPeriod: document.querySelector("#analysisPeriod"),
  partialMonthNote: document.querySelector("#partialMonthNote"),
  totalIncome: document.querySelector("#totalIncome"),
  totalExpenses: document.querySelector("#totalExpenses"),
  netCashflow: document.querySelector("#netCashflow"),
  monthCount: document.querySelector("#monthCount"),
  transactionSummary: document.querySelector("#transactionSummary"),
  exclusionSummary: document.querySelector("#exclusionSummary"),
  toast: document.querySelector("#toast"),
  insights: document.querySelector("#insights"),
  categories: document.querySelector("#categories"),
  merchants: document.querySelector("#merchants"),
  monthlyTrends: document.querySelector("#monthlyTrends"),
  transactions: document.querySelector("#transactions"),
  transactionCount: document.querySelector("#transactionCount"),
  dateModeFilters: [...document.querySelectorAll("input[name='dateMode']")],
  monthFilter: document.querySelector("#monthFilter"),
  rangeSelectionButton: document.querySelector("#rangeSelectionButton"),
  dateRangeDialog: document.querySelector("#dateRangeDialog"),
  closeRangeDialogButton: document.querySelector("#closeRangeDialogButton"),
  cancelRangeDialogButton: document.querySelector("#cancelRangeDialogButton"),
  applyRangeDialogButton: document.querySelector("#applyRangeDialogButton"),
  rangePresetFilter: document.querySelector("#rangePresetFilter"),
  rangePresetButtons: [...document.querySelectorAll("[data-range-preset]")],
  rangeSelectionText: document.querySelector("#rangeSelectionText"),
  customDateRangeFilter: document.querySelector("#customDateRangeFilter"),
  customDateRangeWrap: document.querySelector("#customDateRangeWrap"),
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
  tabs: [...document.querySelectorAll("[data-tab]")],
  tabPanels: [...document.querySelectorAll("[data-panel]")],
  sortButtons: [...document.querySelectorAll("[data-sort]")],
};

for (const tab of elements.tabs) {
  tab.addEventListener("click", () => activateTab(tab.dataset.tab));
}

elements.refreshButton.addEventListener("click", () => sync("recent", 2));
elements.olderButton.addEventListener("click", () => sync("older", 3));
elements.resetButton.addEventListener("click", () => {
  if (confirm("Hard reset deletes the local cache and reloads the latest 6 months. Continue?")) {
    sync("reset", 6);
  }
});
for (const dateModeFilter of elements.dateModeFilters) {
  dateModeFilter.addEventListener("change", () => {
    updateDateFilterVisibility();
    renderTransactions();
  });
}
elements.monthFilter.addEventListener("change", renderTransactions);
elements.rangeSelectionButton.addEventListener("click", openRangeDialog);
elements.closeRangeDialogButton.addEventListener("click", closeRangeDialog);
elements.cancelRangeDialogButton.addEventListener("click", closeRangeDialog);
elements.applyRangeDialogButton.addEventListener("click", applyRangeDialog);
elements.dateRangeDialog.addEventListener("click", (event) => {
  if (event.target === elements.dateRangeDialog) {
    closeRangeDialog();
  }
});
for (const rangePresetButton of elements.rangePresetButtons) {
  rangePresetButton.addEventListener("click", () => chooseRangePreset(rangePresetButton.dataset.rangePreset));
}
elements.searchFilter.addEventListener("input", renderTransactions);
elements.typeFilter.addEventListener("change", renderTransactions);
elements.actualTypeFilter.addEventListener("change", renderTransactions);
elements.categoryFilter.addEventListener("change", renderTransactions);
elements.minAmountFilter.addEventListener("input", renderTransactions);
elements.maxAmountFilter.addEventListener("input", renderTransactions);
elements.clearFiltersButton.addEventListener("click", clearTransactionFilters);
for (const sortButton of elements.sortButtons) {
  sortButton.addEventListener("click", () => updateTransactionSort(sortButton.dataset.sort));
}
for (const exclusionContainer of [elements.transactions, elements.categories, elements.merchants]) {
  exclusionContainer.addEventListener("change", onExclusionToggleChange);
}

await refresh();
setDefaultDateRange();
updateDateFilterVisibility();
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
  elements.transactionSummary.textContent = `${dashboard.summary.transactionCount} transactions cached`;

  renderAnalysisContext();
  renderInsights();
  renderRankList(elements.categories, dashboard.categories, "category");
  renderRankList(elements.merchants, dashboard.merchants, "merchant");
  renderMonthlyTrends();
  renderMonthFilter();
  renderCategoryFilter();
  renderTransactions();
  updateExclusionSummary();
}

function updateExclusionSummary() {
  const summary = formatExclusionSummary(countExclusions(dashboard.exclusions));
  elements.exclusionSummary.textContent = summary;
  elements.exclusionSummary.hidden = summary === "";
}

function renderAnalysisContext() {
  const months = dashboard.cache.months || [];
  elements.analysisPeriod.textContent = months.length
    ? `${months.length} month${months.length === 1 ? "" : "s"} analyzed · ${formatMonthRange(months)}`
    : "No months analyzed yet";

  const includesCurrentMonth = months.includes(monthKey(new Date()));
  elements.partialMonthNote.textContent = includesCurrentMonth
    ? "Current month may be partial; data is only as current as the latest local sync."
    : "Data is cached locally and reflects the latest synced months.";
}

function renderInsights() {
  elements.insights.innerHTML = "";

  if (dashboard.insights.length === 0) {
    elements.insights.innerHTML = `<div class="insight"><strong>No observations yet</strong><p>Sync RiseUp data to see cash-flow observations.</p></div>`;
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

function renderRankList(container, rows, type) {
  container.innerHTML = "";

  if (rows.length === 0) {
    container.innerHTML = `<p>No data yet.</p>`;
    return;
  }

  const largest = Math.max(...rows.map((row) => row.total), 1);

  for (const row of rows) {
    const width = Math.max(3, Math.round((row.total / largest) * 100));
    const excluded = Boolean(row.excluded);
    const item = document.createElement("div");
    item.className = "rank-item";
    if (excluded) {
      item.classList.add("is-excluded");
    }
    item.innerHTML = `
      <div class="rank-item__label">
        <span>${escapeHtml(row.name)} · ${row.count} transactions</span>
        ${excluded ? excludedChipMarkup() : ""}
      </div>
      <strong>${shekel.format(row.total)}</strong>
      ${exclusionToggleMarkup({
        type,
        value: row.name,
        excluded,
        label: `Include ${row.name} in cash-flow totals`,
      })}
      <div class="rank-bar" aria-hidden="true"><span style="width: ${width}%"></span></div>
    `;
    container.append(item);
  }
}

function renderMonthlyTrends() {
  elements.monthlyTrends.innerHTML = "";
  const monthly = dashboard.monthly || [];

  if (monthly.length === 0) {
    elements.monthlyTrends.innerHTML = `<p>No monthly data yet. Sync RiseUp data to build a trend view.</p>`;
    return;
  }

  const maxValue = Math.max(...monthly.flatMap((month) => [month.income, month.expenses]), 1);
  const currentMonth = monthKey(new Date());

  for (const month of monthly) {
    const incomeWidth = Math.max(2, Math.round((month.income / maxValue) * 100));
    const expenseWidth = Math.max(2, Math.round((month.expenses / maxValue) * 100));
    const net = month.income - month.expenses;
    const netClass = net >= 0 ? "income" : "expense";
    const partialLabel = month.month === currentMonth ? " · partial possible" : "";
    const card = document.createElement("article");
    card.className = "trend-card";
    card.innerHTML = `
      <div class="trend-month">
        <strong>${escapeHtml(formatMonthLabel(month.month))}</strong>
        <span class="trend-meta">${month.transactionCount} transactions${partialLabel}</span>
      </div>
      <div class="trend-track" aria-label="${escapeHtml(month.month)} monthly trend">
        <div class="trend-row">
          <span>Income</span>
          <div class="trend-bar income"><span style="width: ${incomeWidth}%"></span></div>
        </div>
        <div class="trend-row">
          <span>Expenses</span>
          <div class="trend-bar expenses"><span style="width: ${expenseWidth}%"></span></div>
        </div>
      </div>
      <div class="trend-values">
        <span>Income <strong>${shekel.format(month.income)}</strong></span>
        <span>Expenses <strong>${shekel.format(month.expenses)}</strong></span>
        <span>Net <strong class="${netClass}">${shekel.format(net)}</strong></span>
      </div>
    `;
    elements.monthlyTrends.append(card);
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
  updateDateFilterSummary();
  const transactions = sortTransactions(
    applyTransactionFilters(
      dashboard.transactions,
      {
        dateMode: getDateMode(),
        month: elements.monthFilter.value,
        rangePreset: elements.rangePresetFilter.value,
        customDateRange: elements.customDateRangeFilter.value,
        query: elements.searchFilter.value,
        type: elements.typeFilter.value,
        actualType: elements.actualTypeFilter.value,
        category: elements.categoryFilter.value,
        minAmount: elements.minAmountFilter.value,
        maxAmount: elements.maxAmountFilter.value,
      },
    ),
    transactionSort,
  );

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
    const excluded = Boolean(transaction.excluded);
    if (excluded) {
      row.classList.add("is-excluded");
    }
    row.innerHTML = `
      <td>${escapeHtml(transaction.transactionDate)}</td>
      <td>${escapeHtml(transaction.businessName)}</td>
      <td>${escapeHtml(transaction.categoryLabel)}</td>
      <td>${escapeHtml(transaction.actualType || "variable")}</td>
      <td class="amount ${amountClass}">${sign}${shekel.format(transaction.amount)}</td>
      <td class="cashflow-cell">
        <div class="cashflow-control">
          ${exclusionToggleMarkup({
            type: "transaction",
            value: transaction.id,
            excluded,
            label: `Include ${transaction.businessName} on ${transaction.transactionDate} in cash-flow totals`,
          })}
          ${excluded ? excludedChipMarkup() : ""}
        </div>
      </td>
    `;
    elements.transactions.append(row);
  }

  renderSortHeaders();
}

function clearTransactionFilters() {
  document.querySelector("input[name='dateMode'][value='month']").checked = true;
  elements.monthFilter.value = "";
  elements.rangePresetFilter.value = "3m";
  setDefaultDateRange();
  elements.searchFilter.value = "";
  elements.typeFilter.value = "";
  elements.actualTypeFilter.value = "";
  elements.categoryFilter.value = "";
  elements.minAmountFilter.value = "";
  elements.maxAmountFilter.value = "";
  updateDateFilterVisibility();
  renderTransactions();
}

function getDateMode() {
  return elements.dateModeFilters.find((filter) => filter.checked)?.value || "month";
}

function setDefaultDateRange() {
  elements.rangePresetFilter.value = elements.rangePresetFilter.value || "3m";
  elements.customDateRangeFilter.value = formatDisplayDateRange(getPresetDateRange("3m"));
  pendingRangePreset = elements.rangePresetFilter.value;
  pendingCustomDateRange = elements.customDateRangeFilter.value;
  updateRangeSelectionText();
}

function updateDateFilterVisibility() {
  const rangeMode = getDateMode() === "range";
  elements.monthFilter.hidden = rangeMode;
  elements.rangeSelectionButton.hidden = !rangeMode;
  updateRangeSelectionText();
}

function openRangeDialog() {
  pendingRangePreset = elements.rangePresetFilter.value || "3m";
  pendingCustomDateRange = elements.customDateRangeFilter.value;
  updateRangeDialogState();
  elements.dateRangeDialog.showModal();
  if (pendingRangePreset === "custom") {
    elements.customDateRangeFilter.focus();
  }
}

function closeRangeDialog() {
  elements.dateRangeDialog.close();
}

function chooseRangePreset(preset) {
  pendingRangePreset = preset;
  updateRangeDialogState();
}

function applyRangeDialog() {
  elements.rangePresetFilter.value = pendingRangePreset;
  if (pendingRangePreset !== "custom") {
    elements.customDateRangeFilter.value = formatDisplayDateRange(getPresetDateRange(pendingRangePreset));
  }
  pendingCustomDateRange = elements.customDateRangeFilter.value;
  closeRangeDialog();
  updateDateFilterVisibility();
  updateRangeSelectionText();
  renderTransactions();
}

function updateRangeDialogState() {
  for (const button of elements.rangePresetButtons) {
    button.classList.toggle("active", button.dataset.rangePreset === pendingRangePreset);
  }

  elements.customDateRangeWrap.hidden = pendingRangePreset !== "custom";
  if (pendingRangePreset === "custom") {
    elements.customDateRangeFilter.value = pendingCustomDateRange || elements.customDateRangeFilter.value;
  }
}

function updateDateFilterSummary() {
  updateRangeSelectionText();
}

function updateRangeSelectionText() {
  elements.rangeSelectionText.textContent = getRangeLabel();
  elements.rangeSelectionButton.title = getRangeDetail();
}

function getRangeLabel() {
  const preset = elements.rangePresetFilter.value || "3m";
  if (preset === "custom") {
    return elements.customDateRangeFilter.value || "Custom dates";
  }

  return rangePresetLabels[preset];
}

function getRangeDetail() {
  const preset = elements.rangePresetFilter.value || "3m";
  if (preset === "custom") {
    return elements.customDateRangeFilter.value || "Custom dates";
  }

  return `${rangePresetLabels[preset]} · ${formatDisplayDateRange(getPresetDateRange(preset))}`;
}

function updateTransactionSort(key) {
  transactionSort =
    transactionSort.key === key
      ? { key, direction: transactionSort.direction === "asc" ? "desc" : "asc" }
      : { key, direction: key === "amount" ? "desc" : "asc" };
  renderTransactions();
}

function renderSortHeaders() {
  for (const sortButton of elements.sortButtons) {
    const active = sortButton.dataset.sort === transactionSort.key;
    const direction = active ? transactionSort.direction : "none";
    sortButton.closest("th").setAttribute("aria-sort", active ? (direction === "asc" ? "ascending" : "descending") : "none");
    sortButton.querySelector(".sort-indicator").textContent = active ? (direction === "asc" ? "▲" : "▼") : "↕";
  }
}

function setButtonsDisabled(disabled) {
  elements.refreshButton.disabled = disabled;
  elements.olderButton.disabled = disabled;
  elements.resetButton.disabled = disabled;
}

function activateTab(tabName) {
  for (const tab of elements.tabs) {
    const isActive = tab.dataset.tab === tabName;
    tab.classList.toggle("active", isActive);
    tab.setAttribute("aria-selected", String(isActive));
  }

  for (const panel of elements.tabPanels) {
    panel.classList.toggle("active", panel.dataset.panel === tabName);
  }
}

function onExclusionToggleChange(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.classList.contains("exclusion-toggle")) {
    return;
  }

  void handleExclusionToggle(input.dataset.exclusionType, input.dataset.exclusionValue, input);
}

async function handleExclusionToggle(type, value, input) {
  const key = `${type}:${value}`;
  if (pendingExclusions.has(key)) {
    return;
  }

  const excluded = !input.checked;
  pendingExclusions.add(key);
  input.disabled = true;

  try {
    const nextDashboard = await fetchJson("/api/exclusions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, value, excluded }),
    });
    dashboard = nextDashboard;
    pendingExclusions.delete(key);
    renderDashboard();
  } catch (error) {
    pendingExclusions.delete(key);
    input.checked = !input.checked;
    input.disabled = false;
    showToast(error.message || "Could not update cash-flow exclusions.");
  }
}

function exclusionToggleMarkup({ type, value, excluded, label }) {
  const disabled = pendingExclusions.has(`${type}:${value}`) ? " disabled" : "";
  const checked = excluded ? "" : " checked";

  return `
    <label class="switch">
      <input
        type="checkbox"
        class="exclusion-toggle"
        role="switch"
        data-exclusion-type="${escapeHtml(type)}"
        data-exclusion-value="${escapeHtml(value)}"
        aria-label="${escapeHtml(label)}"${checked}${disabled}
      />
      <span class="switch__track" aria-hidden="true"><span class="switch__thumb"></span></span>
    </label>
  `;
}

function excludedChipMarkup() {
  return `<span class="excluded-chip">Excluded</span>`;
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  elements.toast.classList.add("visible");

  if (toastTimer) {
    clearTimeout(toastTimer);
  }

  toastTimer = setTimeout(() => {
    elements.toast.classList.remove("visible");
    elements.toast.hidden = true;
  }, 5000);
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

function formatMonthRange(months) {
  const sorted = [...months].sort();
  const first = sorted[0];
  const last = sorted.at(-1);

  return first === last ? formatMonthLabel(first) : `${formatMonthLabel(first)}–${formatMonthLabel(last)}`;
}

function formatMonthLabel(month) {
  const [year, monthNumber] = String(month).split("-").map(Number);
  if (!year || !monthNumber) {
    return month;
  }

  return new Intl.DateTimeFormat("en", { month: "short", year: "numeric" }).format(
    new Date(year, monthNumber - 1, 1),
  );
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}
