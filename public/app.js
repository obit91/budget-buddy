import {
  applyTransactionFilters,
  formatDisplayDateRange,
  getPresetDateRange,
  getTransactionCategories,
  sortTransactions,
} from "./transactionFilters.js";
import {
  resolveInsightsRange,
  buildGenerateLabel,
  usesArgvPromptDelivery,
  normalizeInsightModelOptions,
  resolveInsightModelSelection,
} from "./insightsView.js";
import {
  countExclusions,
  countExclusionsForScope,
  formatExclusionSummary,
  isExclusionResetScope,
  resetExclusionConfirmMessage,
  resetExclusionSuccessMessage,
  summarizeGroupExclusion,
} from "./exclusions.js";
import { escapeHtml } from "./html.js";
import { renderLocalHighlights } from "./localHighlights.js";
import {
  buildCumulativeSeries,
  buildSavingsRateSeries,
  buildCategoryTimeSeries,
  countCompletedMonths,
} from "./charts.js";
import { resolveGateView, setupNoticeForState, formatConnectionLog, PAT_VIEWS } from "./patGateView.js";

const shekel = new Intl.NumberFormat("he-IL", {
  style: "currency",
  currency: "ILS",
  maximumFractionDigits: 0,
});

// Charts tab: geometry, palette, and formatters. Declared here (not beside the
// chart functions at the bottom) so they are initialized before the first
// refresh()/renderCharts() pass that runs once the PAT gate lets the app in.
const CHART = { w: 720, h: 300, pad: { top: 22, right: 22, bottom: 48, left: 68 } };
const PLOT_W = CHART.w - CHART.pad.left - CHART.pad.right;
const PLOT_H = CHART.h - CHART.pad.top - CHART.pad.bottom;
// Chart palette mirrors the CSS design-system tokens. Income = emerald,
// expenses = amber (kept warm rather than red so it stays colour-blind safe
// next to income), net/primary = blue. Category colours are a distinct,
// high-contrast categorical set.
const CATEGORY_COLORS = ["#1d4ed8", "#b45309", "#047857", "#7c3aed", "#0891b2", "#be185d"];
const INCOME_COLOR = "#047857";
const EXPENSE_COLOR = "#b45309";
const NET_COLOR = "#1d4ed8";
const shekelPrecise = new Intl.NumberFormat("he-IL", {
  style: "currency",
  currency: "ILS",
  maximumFractionDigits: 0,
});
const percentFormatter = new Intl.NumberFormat("en", {
  style: "percent",
  maximumFractionDigits: 1,
});
let chartTooltipReady = false;

let dashboard = {
  transactions: [],
  cache: { months: [] },
};
let lastDashboardSignature = null;
// Bumped on every authoritative dashboard update (initial/post-sync refresh,
// exclusion toggle, exclusion reset). The 3-second status poll captures this
// before it fetches /api/dashboard and discards its result if the value moved,
// so an in-flight poll can never clobber a just-applied user change with the
// dashboard state that existed before the change was persisted.
let dashboardEpoch = 0;
let transactionSort = { key: "date", direction: "desc" };
let pendingRangePreset = "3m";
let pendingCustomDateRange = "";
const pendingExclusions = new Set();
let toastTimer = null;

// AI insights panel state (independent of the deterministic dashboard render).
let insightsConfig = emptyInsightsConfig();
let insightsConfigured = false;
let insightsSetupOpen = false;
let insightsGenerating = false;
let insightsConfigSubmitting = false;
const INSIGHTS_CONSENT_KEY = "budget-buddy.insights.consent";
const INSIGHTS_MODEL_KEY = "budget-buddy.insights.model";
const COPILOT_INSTALL_HINT = "Install it with: npm install -g @github/copilot";
const CLAUDE_INSTALL_HINT = "Install Claude Code: npm install -g @anthropic-ai/claude-code";
let insightsModelChoices = readStoredInsightsModelChoices();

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
  breakdownExclusionSummary: document.querySelector("#breakdownExclusionSummary"),
  breakdownToolbar: document.querySelector("#breakdownToolbar"),
  resetExclusionButtons: [...document.querySelectorAll("[data-reset-scope]")],
  localHighlights: document.querySelector("#localHighlights"),
  toast: document.querySelector("#toast"),
  insights: document.querySelector("#insights"),
  insightsStatus: document.querySelector("#insightsStatus"),
  insightsControls: document.querySelector("#insightsControls"),
  insightsAgentDisclosure: document.querySelector("#insightsAgentDisclosure"),
  insightsAgentName: document.querySelector("#insightsAgentName"),
  insightsAgentStatus: document.querySelector("#insightsAgentStatus"),
  insightsModelControl: document.querySelector("#insightsModelControl"),
  insightsModelSelect: document.querySelector("#insightsModelSelect"),
  insightsConsent: document.querySelector("#insightsConsent"),
  insightsPeriodInputs: [...document.querySelectorAll("input[name='insightsPeriod']")],
  generateInsightsButton: document.querySelector("#generateInsightsButton"),
  generateInsightsLabel: document.querySelector("#generateInsightsLabel"),
  insightsConfigureButton: document.querySelector("#insightsConfigureButton"),
  insightsAgentNote: document.querySelector("#insightsAgentNote"),
  insightsPicker: document.querySelector("#insightsPicker"),
  insightsBuiltinAgents: document.querySelector("#insightsBuiltinAgents"),
  insightsCustomAgents: document.querySelector("#insightsCustomAgents"),
  insightsSetupForm: document.querySelector("#insightsSetupForm"),
  insightsCommand: document.querySelector("#insightsCommand"),
  insightsArgs: document.querySelector("#insightsArgs"),
  insightsLabel: document.querySelector("#insightsLabel"),
  insightsSetupError: document.querySelector("#insightsSetupError"),
  insightsSetupCancel: document.querySelector("#insightsSetupCancel"),
  categories: document.querySelector("#categories"),
  merchants: document.querySelector("#merchants"),
  monthlyTrends: document.querySelector("#monthlyTrends"),
  charts: document.querySelector("#charts"),
  chartTooltip: document.querySelector("#chartTooltip"),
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

for (const resetButton of elements.resetExclusionButtons) {
  resetButton.addEventListener("click", () => handleResetExclusions(resetButton.dataset.resetScope));
}

elements.insightsConsent.addEventListener("change", onInsightsConsentChange);
elements.insightsModelSelect.addEventListener("change", onInsightsModelChange);
for (const periodInput of elements.insightsPeriodInputs) {
  periodInput.addEventListener("change", updateInsightsRangeLabel);
}
elements.generateInsightsButton.addEventListener("click", handleGenerateInsights);
elements.insightsConfigureButton.addEventListener("click", toggleInsightsSetup);
elements.insightsPicker.addEventListener("click", handleInsightsPickerClick);
elements.insightsSetupCancel.addEventListener("click", closeInsightsSetup);
elements.insightsSetupForm.addEventListener("submit", handleInsightsConfigSubmit);

setupChartTooltips();

const gate = {
  root: document.querySelector("#patGate"),
  form: document.querySelector("#patForm"),
  input: document.querySelector("#patInput"),
  toggle: document.querySelector("#patToggle"),
  submit: document.querySelector("#patSubmit"),
  submitLabel: document.querySelector("#patSubmitLabel"),
  error: document.querySelector("#patError"),
  retry: document.querySelector("#patRetry"),
  logDetails: document.querySelector("#patLogDetails"),
  log: document.querySelector("#patLog"),
  errorLogDetails: document.querySelector("#patErrorLogDetails"),
  errorLog: document.querySelector("#patErrorLog"),
};

gate.form.addEventListener("submit", handlePatSubmit);
gate.toggle.addEventListener("click", togglePatVisibility);
gate.retry.addEventListener("click", handleGateRetry);

let dashboardStarted = false;

await bootGate();

// Boot gate: verify the RiseUp PAT before touching any dashboard data. The
// dashboard (status polling, /api/dashboard, sync) is only initialized once the
// token is confirmed valid.
async function bootGate() {
  setView("boot");
  await evaluatePatStatus();
}

async function evaluatePatStatus() {
  let status;
  try {
    status = await fetchJson("/api/pat-status");
  } catch {
    showGateError();
    return;
  }

  applyPatState(status && status.state, status && status.detail);
}

function applyPatState(state, detail) {
  const view = resolveGateView(state);

  if (view === PAT_VIEWS.APP) {
    void enterApp();
    return;
  }

  if (view === PAT_VIEWS.ERROR) {
    showGateError(detail);
    return;
  }

  showSetup(state, detail);
}

function setView(view) {
  document.body.dataset.view = view;
}

function showSetup(state, detail) {
  setView("setup");
  const notice = setupNoticeForState(state);
  if (notice) {
    showFieldError(notice);
  } else {
    clearFieldError();
  }
  showSetupLog(detail);
  focusWhenVisible(gate.input);
}

function showGateError(detail) {
  setView("error");
  showErrorLog(detail);
  focusWhenVisible(gate.retry);
}

async function handleGateRetry() {
  await bootGate();
}

async function enterApp() {
  setView("app");
  if (dashboardStarted) {
    return;
  }
  dashboardStarted = true;

  try {
    await refresh();
  } catch (error) {
    elements.syncState.textContent = "Needs attention";
    elements.syncState.className = "pill error";
    elements.cacheStatus.textContent = error.message || "Could not load local data.";
  }

  setDefaultDateRange();
  updateDateFilterVisibility();
  await initInsights();
  setInterval(refreshStatus, 3000);
}

async function handlePatSubmit(event) {
  event.preventDefault();

  // Read the token into a local variable so it never lives in module state.
  let pat = gate.input.value;
  if (!pat || pat.trim() === "") {
    showFieldError("Enter your RiseUp Personal Access Token to continue.");
    gate.input.focus();
    return;
  }

  clearFieldError();
  showSetupLog("");
  setSubmitting(true);
  let entered = false;

  try {
    const result = await fetchJson("/api/pat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pat }),
    });

    if (result && result.ok && result.state === "valid") {
      if (result.warning) {
        console.warn(result.warning);
      }
      entered = true;
      await enterApp();
      return;
    }

    showFieldError((result && result.message) || "That RiseUp token could not be verified. Try again.");
    showSetupLog(result && result.log);
  } catch (error) {
    // 400 (bad input) or a network failure. fetchJson throws with the server message.
    showFieldError(error.message || "Could not submit the token right now. Try again.");
  } finally {
    // Always clear the token from the field and memory once the request resolves.
    gate.input.value = "";
    pat = null;
    setSubmitting(false);
    if (!entered) {
      gate.input.focus();
    }
  }
}

function togglePatVisibility() {
  const reveal = gate.input.type === "password";
  gate.input.type = reveal ? "text" : "password";
  gate.toggle.textContent = reveal ? "Hide" : "Show";
  gate.toggle.setAttribute("aria-pressed", String(reveal));
  gate.input.focus();
}

function setSubmitting(submitting) {
  gate.submit.disabled = submitting;
  gate.input.disabled = submitting;
  gate.toggle.disabled = submitting;
  gate.root.classList.toggle("is-submitting", submitting);
  gate.submitLabel.textContent = submitting ? "Verifying…" : "Verify & continue";
  gate.form.setAttribute("aria-busy", String(submitting));
}

function showFieldError(message) {
  gate.error.textContent = message;
  gate.error.hidden = false;
  gate.input.setAttribute("aria-invalid", "true");
}

function clearFieldError() {
  gate.error.textContent = "";
  gate.error.hidden = true;
  gate.input.removeAttribute("aria-invalid");
}

function showSetupLog(detail) {
  renderConnectionLog(gate.logDetails, gate.log, detail);
}

function showErrorLog(detail) {
  renderConnectionLog(gate.errorLogDetails, gate.errorLog, detail);
}

// Shows the raw connection-failure log in a collapsible panel, or hides the
// panel entirely when there is nothing useful to report.
function renderConnectionLog(details, output, detail) {
  if (!details || !output) {
    return;
  }

  const text = formatConnectionLog(detail);
  if (text === "") {
    output.textContent = "";
    details.hidden = true;
    details.open = false;
    return;
  }

  output.textContent = text;
  details.hidden = false;
}

function focusWhenVisible(element) {
  if (!element) {
    return;
  }
  window.requestAnimationFrame(() => element.focus());
}

async function refresh() {
  const [status, nextDashboard] = await Promise.all([
    fetchJson("/api/status"),
    fetchJson("/api/dashboard"),
  ]);

  dashboard = nextDashboard;
  dashboardEpoch += 1;
  renderStatus(status);
  renderDashboard();
}

function dashboardSignature(value) {
  const cache = (value && value.cache) || {};
  const summary = (value && value.summary) || {};
  return `${cache.updatedAt || ""}|${cache.monthCount ?? ""}|${summary.transactionCount ?? ""}`;
}

async function refreshStatus() {
  const status = await fetchJson("/api/status");
  renderStatus(status);

  if (!status.sync.running) {
    const epoch = dashboardEpoch;
    const nextDashboard = await fetchJson("/api/dashboard");
    if (epoch !== dashboardEpoch) {
      // A user action (toggle/reset/sync) updated the dashboard while this poll
      // was in flight; its payload is now stale, so drop it.
      return;
    }
    const nextSignature = dashboardSignature(nextDashboard);
    if (nextSignature !== lastDashboardSignature) {
      dashboard = nextDashboard;
      renderDashboard();
    }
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
      : "RISEUP_PAT is missing. Reload the page and enter your RiseUp token in the setup screen.";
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
  renderLocalHighlights(elements.localHighlights, dashboard.insights, {
    formatCurrency: (amount) => shekel.format(amount),
  });
  renderRankList(elements.categories, dashboard.categories, "category");
  renderRankList(elements.merchants, dashboard.merchants, "merchant");
  renderMonthlyTrends();
  renderCharts();
  renderMonthFilter();
  renderCategoryFilter();
  renderTransactions();
  updateExclusionSummary();
  lastDashboardSignature = dashboardSignature(dashboard);
}

function updateExclusionSummary() {
  const totalExclusions = countExclusions(dashboard.exclusions);
  const summary = formatExclusionSummary(totalExclusions);
  elements.exclusionSummary.textContent = summary;
  elements.exclusionSummary.hidden = summary === "";

  if (elements.breakdownExclusionSummary) {
    elements.breakdownExclusionSummary.textContent = summary;
    elements.breakdownExclusionSummary.hidden = summary === "";
  }

  if (elements.breakdownToolbar) {
    elements.breakdownToolbar.hidden = totalExclusions === 0;
  }

  updateExclusionResetControls();
}

function updateExclusionResetControls() {
  for (const button of elements.resetExclusionButtons) {
    const scope = button.dataset.resetScope;
    const active = countExclusionsForScope(dashboard.exclusions, scope) > 0;
    button.hidden = !active;
    button.disabled = !active;
  }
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

// ── AI insights panel ────────────────────────────────────────────────────────
// Blank on entry: the panel never auto-populates. On load we only ask the server
// whether an agent is configured (never the agent itself), then show the idle
// generate control or the setup form. The agent runs only when the user clicks.

async function initInsights() {
  applyStoredConsent();
  updateInsightsRangeLabel();

  try {
    applyInsightsConfigSnapshot(await fetchJson("/api/insights/config"));
  } catch {
    applyInsightsConfigSnapshot(emptyInsightsConfig());
  }

  insightsSetupOpen = !insightsConfigured;
  hideInsightsResults();
  setInsightsStatus("", "");
  renderInsightsPanel();
}

function emptyInsightsConfig() {
  return {
    configured: false,
    selected: null,
    builtins: [],
    customAgents: [],
  };
}

function applyInsightsConfigSnapshot(config) {
  insightsConfig = normalizeInsightsConfigSnapshot(config);
  insightsConfigured = Boolean(insightsConfig.configured);
}

function normalizeInsightsConfigSnapshot(config) {
  const selected = normalizePublicAgent(config?.selected);
  return {
    configured: Boolean(config?.configured && selected?.available),
    selected,
    builtins: normalizeAgentList(config?.builtins, normalizePublicAgent),
    customAgents: normalizeAgentList(config?.customAgents, normalizeCustomAgent),
  };
}

function normalizeAgentList(value, normalize) {
  return Array.isArray(value) ? value.map(normalize).filter(Boolean) : [];
}

function normalizePublicAgent(agent) {
  if (!agent || typeof agent !== "object" || typeof agent.id !== "string" || agent.id.trim() === "") {
    return null;
  }
  const id = agent.id.trim();
  const normalized = {
    id,
    label: typeof agent.label === "string" && agent.label.trim() !== "" ? agent.label.trim() : id,
    builtin: Boolean(agent.builtin),
    argvPrompt: Boolean(agent.argvPrompt),
    fullPermissions: Boolean(agent.fullPermissions),
    available: Boolean(agent.available),
  };
  const supportsModelSelection = normalized.builtin || id === "copilot";
  const models = supportsModelSelection ? normalizeInsightModelOptions(agent.models) : [];
  if (models.length > 0) {
    normalized.models = models;
    normalized.defaultModel =
      typeof agent.defaultModel === "string" && agent.defaultModel.trim() !== ""
        ? agent.defaultModel.trim()
        : null;
  }
  return normalized;
}

function normalizeCustomAgent(agent) {
  if (!agent || typeof agent !== "object" || typeof agent.id !== "string" || agent.id.trim() === "") {
    return null;
  }
  const command = typeof agent.command === "string" ? agent.command.trim() : "";
  const id = agent.id.trim();
  return {
    id,
    label:
      typeof agent.label === "string" && agent.label.trim() !== ""
        ? agent.label.trim()
        : command || id,
    command,
    args: Array.isArray(agent.args) ? agent.args.filter((arg) => typeof arg === "string") : [],
  };
}

function getInsightsSelection() {
  return {
    dateMode: "range",
    rangePreset: selectedInsightsPeriod(),
  };
}

function selectedInsightsPeriod() {
  const checked = elements.insightsPeriodInputs.find((input) => input.checked);
  return checked ? checked.value : "3m";
}

function currentInsightsRange() {
  return resolveInsightsRange(getInsightsSelection());
}

function updateInsightsRangeLabel() {
  if (!elements.generateInsightsLabel) {
    return;
  }
  elements.generateInsightsLabel.textContent = buildGenerateLabel(currentInsightsRange());
}

function selectedInsightsAgent() {
  return insightsConfig.selected;
}

function selectedInsightsAgentLabel() {
  return selectedInsightsAgent()?.label || "Selected agent";
}

function renderInsightsPanel() {
  elements.insightsControls.hidden = false;
  elements.insightsPicker.hidden = !insightsSetupOpen;
  elements.insightsConfigureButton.setAttribute("aria-expanded", String(insightsSetupOpen));
  elements.insightsConfigureButton.disabled =
    insightsConfigSubmitting || (!insightsConfigured && insightsSetupOpen);
  elements.insightsConfigureButton.textContent = insightsSetupOpen
    ? insightsConfigured
      ? "Hide picker"
      : "Choose agent"
    : insightsConfigured
      ? "Change agent"
      : "Choose agent";
  elements.insightsSetupCancel.hidden = !insightsConfigured;

  updateInsightsAgentNote();
  renderInsightsModelSelector();
  renderInsightsAgentLists();
  updateInsightsSetupSubmit();
  syncGenerateAvailability();
}

function updateInsightsAgentNote() {
  const selected = selectedInsightsAgent();

  if (!selected) {
    setInsightsAgentStatus("Agent: Not selected", "Choose agent", "attention");
    elements.insightsAgentNote.textContent =
      "Choose GitHub Copilot CLI for a no-configuration path, or add a custom CLI agent.";
    updateInsightsAgentDisclosure();
    return;
  }

  if (!selected.available) {
    setInsightsAgentStatus(`Agent: ${selected.label}`, "Not installed", "error");
    elements.insightsAgentNote.textContent = `${selected.label} is selected but unavailable. ${installHintForAgent(selected)}`;
    updateInsightsAgentDisclosure();
    return;
  }

  setInsightsAgentStatus(`Agent: ${selected.label}`, "Ready", "ok");
  elements.insightsAgentNote.textContent = selected.builtin
    ? `${selected.label} is ready. No Budget Buddy configuration required.`
    : `Sends an aggregate summary of the selected range to ${selected.label}, which may be an external service.`;
  updateInsightsAgentDisclosure();
}

function renderInsightsModelSelector() {
  const selected = selectedInsightsAgent();
  const models = selected?.available ? normalizeInsightModelOptions(selected.models) : [];

  if (!selected || models.length === 0) {
    elements.insightsModelControl.hidden = true;
    elements.insightsModelSelect.innerHTML = "";
    return;
  }

  const resolvedModel = resolveInsightModelSelection(
    { ...selected, models },
    readStoredInsightsModelChoice(selected.id),
  );

  elements.insightsModelSelect.innerHTML = "";
  for (const model of models) {
    const option = document.createElement("option");
    option.value = model.id;
    option.textContent = model.label;
    elements.insightsModelSelect.append(option);
  }
  elements.insightsModelSelect.value = resolvedModel;
  elements.insightsModelControl.hidden = false;
}

function setInsightsAgentStatus(label, status, tone) {
  elements.insightsAgentName.textContent = label;
  elements.insightsAgentStatus.textContent = status;
  elements.insightsAgentStatus.className = `ai-insights__chip ai-insights__chip--${tone}`;
}

function updateInsightsAgentDisclosure() {
  const selected = selectedInsightsAgent();
  const warnings = [];

  if (selected?.argvPrompt) {
    warnings.push(
      "This selected agent receives the prompt as a command argument, so the financial summary may be visible to other local processes while it runs.",
    );
  }
  if (selected?.fullPermissions) {
    warnings.push("It also runs with full tool permissions and can read files or run commands on this machine.");
  }

  elements.insightsAgentDisclosure.textContent = warnings.join(" ");
  elements.insightsAgentDisclosure.hidden = warnings.length === 0;
}

function renderInsightsAgentLists() {
  elements.insightsBuiltinAgents.innerHTML =
    insightsConfig.builtins.length > 0
      ? insightsConfig.builtins.map(builtInAgentMarkup).join("")
      : `<p class="ai-insights__empty">No built-in agents were reported by the server.</p>`;

  elements.insightsCustomAgents.innerHTML =
    insightsConfig.customAgents.length > 0
      ? insightsConfig.customAgents.map(customAgentMarkup).join("")
      : `<p class="ai-insights__empty">No custom agents yet. Add one below if you use another local CLI.</p>`;
}

function builtInAgentMarkup(agent) {
  const selected = isSelectedInsightsAgent(agent.id);
  const available = Boolean(agent.available);
  const buttonLabel = selected && available ? "Selected" : available ? "Use" : "Not installed";
  const disabled = selected || !available || insightsConfigSubmitting;
  const recommended = agent.id === "copilot" ? "Recommended · no setup" : "Built-in";
  const note = available
    ? "Works out of the box once the local CLI is installed."
    : `Not installed. ${installHintForAgent(agent)}`;

  return `
    <article class="ai-insights__agent-card${selected ? " is-selected" : ""}">
      <div class="ai-insights__agent-card-head">
        <div>
          <h5>${escapeHtml(agent.label)}</h5>
          <div class="ai-insights__badges">
            <span class="ai-insights__chip ai-insights__chip--ok">${escapeHtml(recommended)}</span>
            ${agent.argvPrompt ? `<span class="ai-insights__chip">argv prompt</span>` : ""}
            ${agent.fullPermissions ? `<span class="ai-insights__chip">full tools</span>` : ""}
          </div>
        </div>
        <button
          type="button"
          class="secondary"
          data-insights-action="select"
          data-agent-id="${escapeHtml(agent.id)}"
          ${disabled ? "disabled" : ""}
        >${buttonLabel}</button>
      </div>
      <p>${escapeHtml(note)}</p>
    </article>
  `;
}

function customAgentMarkup(agent) {
  const selected = isSelectedInsightsAgent(agent.id);
  const command = formatAgentCommand(agent);
  const usesArgPrompt = usesArgvPromptDelivery(agent.args);

  return `
    <article class="ai-insights__agent-card${selected ? " is-selected" : ""}">
      <div class="ai-insights__agent-card-head">
        <div>
          <h5>${escapeHtml(agent.label)}</h5>
          <code>${escapeHtml(command)}</code>
        </div>
        <div class="ai-insights__agent-card-actions">
          <button
            type="button"
            class="secondary"
            data-insights-action="select"
            data-agent-id="${escapeHtml(agent.id)}"
            ${selected || insightsConfigSubmitting ? "disabled" : ""}
          >${selected ? "Selected" : "Use"}</button>
          <button
            type="button"
            class="danger"
            data-insights-action="remove"
            data-agent-id="${escapeHtml(agent.id)}"
            ${insightsConfigSubmitting ? "disabled" : ""}
          >Remove</button>
        </div>
      </div>
      <p>${usesArgPrompt ? "Prompt is delivered in argv through {prompt}." : "Prompt is delivered on stdin."}</p>
    </article>
  `;
}

function isSelectedInsightsAgent(id) {
  return selectedInsightsAgent()?.id === id;
}

function formatAgentCommand(agent) {
  return [agent.command, ...(agent.args || [])].filter(Boolean).join(" ");
}

function installHintForAgent(agent) {
  const id = String(agent?.id || "").toLowerCase();
  const label = String(agent?.label || "").toLowerCase();
  if (id === "copilot" || label.includes("copilot")) {
    return COPILOT_INSTALL_HINT;
  }
  if (id === "claude" || label.includes("claude")) {
    return CLAUDE_INSTALL_HINT;
  }
  return "Check that its command is installed and available on PATH.";
}

function onInsightsConsentChange() {
  storeConsent(elements.insightsConsent.checked);
  syncGenerateAvailability();
}

function onInsightsModelChange() {
  const selected = selectedInsightsAgent();
  if (!selected?.id) {
    return;
  }
  storeInsightsModelChoice(selected.id, elements.insightsModelSelect.value);
}

function insightsConsentAccepted() {
  return elements.insightsConsent.checked;
}

function selectedInsightsModelId() {
  const selected = selectedInsightsAgent();
  if (!selected?.available) {
    return "";
  }
  return resolveInsightModelSelection(
    selected,
    elements.insightsModelSelect.value || readStoredInsightsModelChoice(selected.id),
  );
}

function syncGenerateAvailability() {
  elements.generateInsightsButton.disabled =
    insightsGenerating || !insightsConfigured || !insightsConsentAccepted();
}

function setInsightsGenerating(generating) {
  insightsGenerating = generating;
  elements.generateInsightsButton.classList.toggle("is-generating", generating);
  elements.generateInsightsButton.setAttribute("aria-busy", String(generating));
  syncGenerateAvailability();
}

function setInsightsStatus(message, tone) {
  elements.insightsStatus.textContent = message || "";
  elements.insightsStatus.hidden = !message;
  elements.insightsStatus.className = tone
    ? `ai-insights__status ai-insights__status--${tone}`
    : "ai-insights__status";
}

async function handleGenerateInsights() {
  if (insightsGenerating) {
    return;
  }

  if (!insightsConfigured) {
    insightsSetupOpen = true;
    renderInsightsPanel();
    setInsightsStatus("Choose an installed agent before generating insights.", "error");
    focusInsightsPicker();
    return;
  }

  if (!insightsConsentAccepted()) {
    setInsightsStatus("Tick the consent box above before generating.", "error");
    elements.insightsConsent.focus();
    return;
  }

  const resolved = currentInsightsRange();
  if (!resolved.start || !resolved.end) {
    setInsightsStatus(
      "That date range isn't complete. Fix the custom range on the Transactions tab, then try again.",
      "error",
    );
    return;
  }

  setInsightsGenerating(true);
  setInsightsStatus(`Generating insights for ${resolved.label}…`, "loading");

  try {
    const payload = {
      range: {
        mode: resolved.mode,
        preset: resolved.preset,
        month: resolved.month,
        start: resolved.start,
        end: resolved.end,
        label: resolved.label,
      },
      consent: true,
    };
    const model = selectedInsightsModelId();
    if (model) {
      payload.model = model;
    }
    const { body } = await requestInsights(payload);
    applyInsightsResult(body, resolved);
  } catch (error) {
    setInsightsStatus(error.message || "Could not reach the insights service. Try again.", "error");
  } finally {
    setInsightsGenerating(false);
  }
}

// The generate endpoint carries meaning in its `state` field even on 400/409,
// so (unlike fetchJson) we read the JSON body regardless of HTTP status.
async function requestInsights(payload) {
  const response = await fetch("/api/insights/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  let body = {};
  try {
    body = await response.json();
  } catch {
    body = {};
  }

  return { status: response.status, body };
}

function applyInsightsResult(body, resolved) {
  if (body && body.error === "consent_required") {
    elements.insightsConsent.checked = false;
    storeConsent(false);
    syncGenerateAvailability();
    setInsightsStatus("Consent is required before generating. Tick the box and try again.", "error");
    return;
  }

  if (body && body.agent) {
    updateSelectedAgentFromGenerate(body.agent);
    renderInsightsPanel();
  }

  switch (body && body.state) {
    case "ok":
      renderInsightsSuccess(body, resolved);
      break;
    case "not_configured":
      insightsConfig = { ...insightsConfig, configured: false, selected: null };
      insightsConfigured = false;
      insightsSetupOpen = true;
      hideInsightsResults();
      renderInsightsPanel();
      setInsightsStatus("Choose an agent below to generate insights.", "");
      focusInsightsPicker();
      break;
    case "agent_unavailable":
      insightsConfigured = false;
      insightsConfig = { ...insightsConfig, configured: false };
      insightsSetupOpen = true;
      hideInsightsResults();
      renderInsightsPanel();
      setInsightsStatus(body.message || "The selected insights agent is not available.", "error");
      focusInsightsPicker();
      break;
    case "agent_error":
      setInsightsStatus(`${body.message || "The agent couldn't complete the request."} You can retry.`, "error");
      break;
    case "timeout":
      setInsightsStatus(`${body.message || "The agent timed out."} You can retry.`, "error");
      break;
    case "invalid_range":
      setInsightsStatus(
        body.message || "That date range isn't valid. Adjust it on the Transactions tab and retry.",
        "error",
      );
      break;
    case "busy":
      setInsightsStatus(
        body.message || "A generation is already running. Wait for it to finish, then retry.",
        "error",
      );
      break;
    default:
      setInsightsStatus((body && body.message) || "Could not generate insights right now.", "error");
  }
}

function updateSelectedAgentFromGenerate(agent) {
  const selected = normalizePublicAgent(agent);
  if (!selected) {
    return;
  }
  insightsConfig = {
    ...insightsConfig,
    configured: Boolean(selected.available),
    selected,
  };
  insightsConfigured = Boolean(selected.available);
}

function renderInsightsSuccess(body, resolved) {
  const insights = Array.isArray(body.insights) ? body.insights : [];
  const raw = typeof body.raw === "string" ? body.raw : "";

  if (insights.length > 0) {
    renderInsightCards(insights);
    const count = insights.length;
    setInsightsStatus(
      `Generated ${count} observation${count === 1 ? "" : "s"} for ${resolved.label}.`,
      "ok",
    );
    return;
  }

  if (raw.trim() !== "") {
    renderInsightsRaw(raw);
    setInsightsStatus(`Generated for ${resolved.label}. Showing the agent's response.`, "ok");
    return;
  }

  renderInsightsEmpty();
  setInsightsStatus(`The agent returned no observations for ${resolved.label}.`, "ok");
}

function renderInsightCards(insights) {
  elements.insights.innerHTML = "";
  for (const insight of insights) {
    elements.insights.insertAdjacentHTML("beforeend", insightCardMarkup(insight));
  }
  elements.insights.hidden = false;
}

function insightCardMarkup(insight) {
  const severity = ["info", "watch", "alert"].includes(insight.severity) ? insight.severity : null;
  const severityClass = severity ? ` insight--${severity}` : "";
  const rawAmount = insight.amount;
  const hasAmount =
    rawAmount !== null && rawAmount !== undefined && Number.isFinite(Number(rawAmount));
  const amountMarkup = hasAmount
    ? `<span class="insight__amount">${shekel.format(Number(rawAmount))}</span>`
    : "";

  return `
    <article class="insight${severityClass}">
      <div class="insight__head">
        <strong>${escapeHtml(insight.title)}</strong>
        ${amountMarkup}
      </div>
      <p>${escapeHtml(insight.body)}</p>
    </article>
  `;
}

function renderInsightsRaw(raw) {
  elements.insights.innerHTML = `
    <article class="insight insight--raw">
      <strong>Agent response</strong>
      <p>${escapeHtml(raw)}</p>
    </article>
  `;
  elements.insights.hidden = false;
}

function renderInsightsEmpty() {
  elements.insights.innerHTML = `
    <article class="insight insight--raw">
      <strong>No observations</strong>
      <p>The agent didn't return any observations for this range. Try a wider date range or retry.</p>
    </article>
  `;
  elements.insights.hidden = false;
}

function hideInsightsResults() {
  elements.insights.innerHTML = "";
  elements.insights.hidden = true;
}

function toggleInsightsSetup() {
  if (insightsSetupOpen && insightsConfigured) {
    closeInsightsSetup();
    return;
  }
  openInsightsSetup();
}

function openInsightsSetup({ focus = true } = {}) {
  insightsSetupOpen = true;
  clearInsightsSetupError();
  renderInsightsPanel();
  if (focus) {
    focusInsightsPicker();
  }
}

function closeInsightsSetup() {
  if (!insightsConfigured) {
    return;
  }
  insightsSetupOpen = false;
  clearInsightsSetupError();
  renderInsightsPanel();
  focusWhenVisible(elements.insightsConfigureButton);
}

function focusInsightsPicker() {
  const firstSelectable = elements.insightsPicker.querySelector(
    "[data-insights-action='select']:not(:disabled)",
  );
  focusWhenVisible(firstSelectable || elements.insightsCommand || elements.insightsPicker);
}

async function handleInsightsPickerClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  const button = target?.closest("[data-insights-action]");
  if (!button || !elements.insightsPicker.contains(button) || insightsConfigSubmitting) {
    return;
  }

  const id = button.dataset.agentId;
  if (!id) {
    return;
  }

  if (button.dataset.insightsAction === "select") {
    await selectInsightsAgent(id);
  } else if (button.dataset.insightsAction === "remove") {
    await removeInsightsAgent(id);
  }
}

async function selectInsightsAgent(id) {
  clearInsightsSetupError();
  setInsightsConfigSubmitting(true);

  try {
    applyInsightsConfigSnapshot(
      await postInsightsConfigAction({ action: "select", agent: id }),
    );
    hideInsightsResults();
    insightsSetupOpen = !insightsConfigured;
    renderInsightsPanel();

    if (insightsConfigured) {
      setInsightsStatus(`Agent “${selectedInsightsAgentLabel()}” is ready. Generate insights whenever you like.`, "ok");
      focusWhenVisible(insightsConsentAccepted() ? elements.generateInsightsButton : elements.insightsConsent);
    } else {
      setInsightsStatus(`${selectedInsightsAgentLabel()} is not available. ${installHintForAgent(selectedInsightsAgent())}`, "error");
      focusInsightsPicker();
    }
  } catch (error) {
    showInsightsSetupError(error.message || "Could not select that agent. Try again.");
  } finally {
    setInsightsConfigSubmitting(false);
  }
}

async function removeInsightsAgent(id) {
  clearInsightsSetupError();
  const wasSelected = isSelectedInsightsAgent(id);
  setInsightsConfigSubmitting(true);

  try {
    applyInsightsConfigSnapshot(await postInsightsConfigAction({ action: "remove", id }));
    hideInsightsResults();
    insightsSetupOpen = !insightsConfigured || insightsSetupOpen;
    renderInsightsPanel();
    setInsightsStatus(
      wasSelected
        ? "Removed the selected agent. Choose another agent before generating insights."
        : "Custom agent removed.",
      wasSelected ? "" : "ok",
    );
    if (wasSelected) {
      focusInsightsPicker();
    }
  } catch (error) {
    showInsightsSetupError(error.message || "Could not remove that agent. Try again.");
  } finally {
    setInsightsConfigSubmitting(false);
  }
}

async function handleInsightsConfigSubmit(event) {
  event.preventDefault();

  const command = elements.insightsCommand.value.trim();
  if (command === "") {
    showInsightsSetupError("Enter the command that runs your agent.");
    elements.insightsCommand.focus();
    return;
  }

  const args = elements.insightsArgs.value.trim()
    ? elements.insightsArgs.value.trim().split(/\s+/).filter(Boolean)
    : [];
  const label = elements.insightsLabel.value.trim();
  const payload = { action: "add", command, args };
  if (label) {
    payload.label = label;
  }

  clearInsightsSetupError();
  setInsightsConfigSubmitting(true);

  try {
    applyInsightsConfigSnapshot(await postInsightsConfigAction(payload));
    insightsSetupOpen = !insightsConfigured;
    elements.insightsSetupForm.reset();
    hideInsightsResults();
    renderInsightsPanel();

    if (insightsConfigured) {
      setInsightsStatus(`Agent “${selectedInsightsAgentLabel()}” is ready. Generate insights whenever you like.`, "ok");
      focusWhenVisible(insightsConsentAccepted() ? elements.generateInsightsButton : elements.insightsConsent);
    } else {
      setInsightsStatus(`${selectedInsightsAgentLabel()} was added but is not available. ${installHintForAgent(selectedInsightsAgent())}`, "error");
      focusInsightsPicker();
    }
  } catch (error) {
    showInsightsSetupError(error.message || "Could not add the agent. Check the command and try again.");
  } finally {
    setInsightsConfigSubmitting(false);
  }
}

async function postInsightsConfigAction(payload) {
  return fetchJson("/api/insights/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

function setInsightsConfigSubmitting(submitting) {
  insightsConfigSubmitting = submitting;
  renderInsightsPanel();
}

function updateInsightsSetupSubmit() {
  const submit = elements.insightsSetupForm.querySelector("#insightsSetupSubmit");
  if (submit) {
    submit.disabled = insightsConfigSubmitting;
    submit.textContent = insightsConfigSubmitting ? "Working…" : "Add custom agent";
  }
}

function showInsightsSetupError(message) {
  elements.insightsSetupError.textContent = message;
  elements.insightsSetupError.hidden = false;
  elements.insightsCommand.setAttribute("aria-invalid", "true");
}

function clearInsightsSetupError() {
  elements.insightsSetupError.textContent = "";
  elements.insightsSetupError.hidden = true;
  elements.insightsCommand.removeAttribute("aria-invalid");
}

function applyStoredConsent() {
  const accepted = readStoredConsent();
  elements.insightsConsent.checked = accepted;
  syncGenerateAvailability();
}

function readStoredConsent() {
  try {
    return window.localStorage.getItem(INSIGHTS_CONSENT_KEY) === "1";
  } catch {
    return false;
  }
}

function storeConsent(accepted) {
  try {
    if (accepted) {
      window.localStorage.setItem(INSIGHTS_CONSENT_KEY, "1");
    } else {
      window.localStorage.removeItem(INSIGHTS_CONSENT_KEY);
    }
  } catch {
    // localStorage may be unavailable (private mode); consent still holds for
    // this session via the checkbox state, so we silently continue.
  }
}

function readStoredInsightsModelChoices() {
  try {
    const raw = window.localStorage.getItem(INSIGHTS_MODEL_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed).filter(
        ([agentId, modelId]) =>
          typeof agentId === "string" &&
          agentId.trim() !== "" &&
          typeof modelId === "string" &&
          modelId.trim() !== "",
      ),
    );
  } catch {
    return {};
  }
}

function readStoredInsightsModelChoice(agentId) {
  const id = typeof agentId === "string" ? agentId.trim() : "";
  return id ? insightsModelChoices[id] || null : null;
}

function storeInsightsModelChoice(agentId, modelId) {
  const id = typeof agentId === "string" ? agentId.trim() : "";
  const value = typeof modelId === "string" ? modelId.trim() : "";
  if (!id || !value) {
    return;
  }

  insightsModelChoices = { ...insightsModelChoices, [id]: value };
  try {
    window.localStorage.setItem(INSIGHTS_MODEL_KEY, JSON.stringify(insightsModelChoices));
  } catch {
    // Keep the selected model in memory for this session if localStorage is
    // unavailable; persistence is best-effort like consent.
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
    const groupExclusion = excluded
      ? { total: 0, excluded: 0 }
      : summarizeGroupExclusion(dashboard.transactions, { type, name: row.name });
    const exclusionNote =
      groupExclusion.excluded > 0
        ? `<span class="exclusion-note">${groupExclusion.excluded} of ${groupExclusion.total} transaction${groupExclusion.total === 1 ? "" : "s"} excluded</span>`
        : "";
    const item = document.createElement("div");
    item.className = "rank-item";
    if (excluded) {
      item.classList.add("is-excluded");
    }
    item.innerHTML = `
      <div class="rank-item__label">
        <span>${escapeHtml(row.name)} · ${row.count} transactions</span>
        ${excluded ? excludedChipMarkup() : ""}
        ${exclusionNote}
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
  const monthly = [...(dashboard.monthly || [])].sort((a, b) => b.month.localeCompare(a.month));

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
    const controlledByBreakdown =
      transaction.excludedReason === "category" || transaction.excludedReason === "merchant";
    const breakdownDisabledReason = controlledByBreakdown
      ? `Excluded via its ${transaction.excludedReason} — toggle it from the Breakdown tab`
      : "";
    const excludedChipLabel = controlledByBreakdown
      ? `Excluded via ${transaction.excludedReason}`
      : "Excluded";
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
            forcedDisabled: controlledByBreakdown,
            disabledReason: breakdownDisabledReason,
          })}
          ${excluded ? excludedChipMarkup(excludedChipLabel) : ""}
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
  updateInsightsRangeLabel();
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
    dashboardEpoch += 1;
    pendingExclusions.delete(key);
    renderDashboard();
  } catch (error) {
    pendingExclusions.delete(key);
    input.checked = !input.checked;
    input.disabled = false;
    showToast(error.message || "Could not update cash-flow exclusions.");
  }
}

let resetExclusionsPending = false;

async function handleResetExclusions(scope) {
  if (!isExclusionResetScope(scope) || resetExclusionsPending) {
    return;
  }

  if (countExclusionsForScope(dashboard.exclusions, scope) === 0) {
    return;
  }

  if (!confirm(resetExclusionConfirmMessage(scope))) {
    return;
  }

  resetExclusionsPending = true;
  for (const button of elements.resetExclusionButtons) {
    button.disabled = true;
  }

  try {
    const nextDashboard = await fetchJson("/api/exclusions/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope }),
    });
    dashboard = nextDashboard;
    dashboardEpoch += 1;
    renderDashboard();
    showToast(resetExclusionSuccessMessage(scope));
  } catch (error) {
    showToast(error.message || "Could not reset cash-flow exclusions.");
    updateExclusionResetControls();
  } finally {
    resetExclusionsPending = false;
  }
}

function exclusionToggleMarkup({ type, value, excluded, label, forcedDisabled = false, disabledReason = "" }) {
  const isDisabled = pendingExclusions.has(`${type}:${value}`) || forcedDisabled;
  const disabled = isDisabled ? " disabled" : "";
  const checked = excluded ? "" : " checked";
  const accessibleLabel = forcedDisabled && disabledReason ? disabledReason : label;
  const title = forcedDisabled && disabledReason ? ` title="${escapeHtml(disabledReason)}"` : "";
  const switchClass = forcedDisabled ? "switch switch--locked" : "switch";

  return `
    <label class="${switchClass}"${title}>
      <input
        type="checkbox"
        class="exclusion-toggle"
        role="switch"
        data-exclusion-type="${escapeHtml(type)}"
        data-exclusion-value="${escapeHtml(value)}"
        aria-label="${escapeHtml(accessibleLabel)}"${checked}${disabled}${title}
      />
      <span class="switch__track" aria-hidden="true"><span class="switch__thumb"></span></span>
    </label>
  `;
}

function excludedChipMarkup(label = "Excluded") {
  return `<span class="excluded-chip">${escapeHtml(label)}</span>`;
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

/* ── Charts tab ─────────────────────────────────────────────────────────────
 * Hand-crafted, dependency-free inline SVG. Everything below is presentation:
 * the pure data reshaping lives in charts.js. All series honor exclusions
 * (monthly is pre-excluded; category series filters excluded transactions).
 * Chart constants/formatters are declared near the top of the module because
 * they are read during the first refresh() render pass after the PAT gate.
 */

function renderCharts() {
  const container = elements.charts;
  if (!container) {
    return;
  }

  const monthly = [...(dashboard.monthly || [])]
    .filter((entry) => entry && /^\d{4}-\d{2}$/.test(String(entry.month)))
    .sort((a, b) => String(a.month).localeCompare(String(b.month)));
  const currentMonth = monthKey(new Date());

  if (countCompletedMonths(monthly, currentMonth) < 2) {
    container.innerHTML = chartsEmptyStateMarkup();
    return;
  }

  const months = monthly.map((entry) => entry.month);
  const partialIndex = monthly.at(-1).month === currentMonth ? monthly.length - 1 : -1;
  const partialLabel = partialIndex >= 0 ? formatMonthTick(months[partialIndex]) : "";

  const cumulative = buildCumulativeSeries(monthly);
  const savings = buildSavingsRateSeries(monthly);
  const categories = buildCategoryTimeSeries(dashboard.transactions || [], { months, topN: 5 });

  container.innerHTML = [
    buildIncomeExpenseNetChart(monthly, months, partialIndex, partialLabel),
    buildCumulativeChart(cumulative, months, partialIndex, partialLabel),
    buildSavingsRateChart(savings, months, partialIndex, partialLabel),
    buildCategoryTrendChart(categories, partialIndex, partialLabel),
  ].join("");
}

function chartsEmptyStateMarkup() {
  return `
    <div class="chart-empty" role="status">
      <svg viewBox="0 0 48 48" class="chart-empty__icon" aria-hidden="true">
        <path d="M6 40h36" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
        <path d="M6 40V10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
        <path d="M12 32l8-9 7 5 11-15" fill="none" stroke="currentColor" stroke-width="2.4"
          stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 5" opacity="0.7" />
      </svg>
      <h3>Not enough history yet</h3>
      <p>Charts need at least two completed months of cash flow. Sync more months from
        <strong>Data &amp; Sync</strong> to unlock trends over time.</p>
    </div>
  `;
}

function buildIncomeExpenseNetChart(monthly, months, partialIndex, partialLabel) {
  const prefix = "ce1";
  const n = months.length;
  const nets = monthly.map((entry) => entry.income - entry.expenses);
  const dataMax = Math.max(0, ...monthly.map((entry) => Math.max(entry.income, entry.expenses)), ...nets);
  const dataMin = Math.min(0, ...nets);
  const domain = niceTicks(dataMin, dataMax);
  const yScale = makeYScale(domain.min, domain.max);
  const bandW = PLOT_W / n;
  const xCenter = (index) => CHART.pad.left + bandW * (index + 0.5);
  const groupW = Math.min(bandW * 0.64, 66);
  const barW = (groupW - groupW * 0.14) / 2;
  const y0 = yScale(0);

  const bars = monthly
    .map((entry, index) => {
      const partial = index === partialIndex;
      const left = xCenter(index) - groupW / 2;
      const expenseLeft = left + barW + groupW * 0.14;
      const incomeFill = partial ? `url(#${prefix}-hatch-income)` : INCOME_COLOR;
      const expenseFill = partial ? `url(#${prefix}-hatch-expense)` : EXPENSE_COLOR;
      return `
        <rect class="chart-bar" x="${left.toFixed(1)}" y="${yScale(entry.income).toFixed(1)}"
          width="${barW.toFixed(1)}" height="${Math.max(0, y0 - yScale(entry.income)).toFixed(1)}"
          rx="3" fill="${incomeFill}" ${tip(`${formatMonthTick(entry.month)} · Income`, shekelPrecise.format(entry.income))}></rect>
        <rect class="chart-bar" x="${expenseLeft.toFixed(1)}" y="${yScale(entry.expenses).toFixed(1)}"
          width="${barW.toFixed(1)}" height="${Math.max(0, y0 - yScale(entry.expenses)).toFixed(1)}"
          rx="3" fill="${expenseFill}" ${tip(`${formatMonthTick(entry.month)} · Expenses`, shekelPrecise.format(entry.expenses))}></rect>`;
    })
    .join("");

  const netPoints = nets.map((net, index) => ({ x: xCenter(index), y: yScale(net) }));
  const solidEnd = partialIndex >= 0 ? partialIndex - 1 : n - 1;
  const netLine = linePathSegments(netPoints, solidEnd, NET_COLOR);
  const netMarkers = monthly
    .map((entry, index) => {
      const net = nets[index];
      const partial = index === partialIndex;
      return marker(netPoints[index].x, netPoints[index].y, NET_COLOR, partial,
        `${formatMonthTick(entry.month)} · Net`, shekelPrecise.format(net));
    })
    .join("");

  const latestNet = nets.at(-1);
  const summary = `Income versus expenses with net over ${n} months. Latest net ${shekelPrecise.format(latestNet)} in ${formatMonthTick(months.at(-1))}${partialIndex >= 0 ? ` (partial)` : ""}.`;
  const legend = legendMarkup([
    { label: "Income", color: INCOME_COLOR, shape: "bar" },
    { label: "Expenses", color: EXPENSE_COLOR, shape: "bar" },
    { label: "Net", color: NET_COLOR, shape: "line" },
    ...(partialIndex >= 0 ? [{ label: `${partialLabel} partial`, shape: "hatch" }] : []),
  ]);

  return chartCard({
    prefix,
    eyebrow: "Headline",
    title: "Income vs expenses & net",
    summary,
    legend,
    defs: `
      ${hatchPattern(`${prefix}-hatch-income`, INCOME_COLOR)}
      ${hatchPattern(`${prefix}-hatch-expense`, EXPENSE_COLOR)}
    `,
    body: `
      ${yGridMarkup(domain.ticks, yScale, formatCompactShekel)}
      ${zeroLineMarkup(domain.min, yScale)}
      ${xLabelsMarkup(months, xCenter)}
      ${bars}
      ${netLine}
      ${netMarkers}
    `,
  });
}

function buildCumulativeChart(series, months, partialIndex, partialLabel) {
  const prefix = "cum2";
  const n = series.length;
  const values = series.map((point) => point.cumulative);
  const domain = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const yScale = makeYScale(domain.min, domain.max);
  const bandW = PLOT_W / n;
  const xCenter = (index) => CHART.pad.left + bandW * (index + 0.5);
  const points = values.map((value, index) => ({ x: xCenter(index), y: yScale(value) }));
  const y0 = yScale(0);

  const areaPath = `M ${points[0].x.toFixed(1)} ${y0.toFixed(1)} `
    + points.map((point) => `L ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ")
    + ` L ${points.at(-1).x.toFixed(1)} ${y0.toFixed(1)} Z`;

  const solidEnd = partialIndex >= 0 ? partialIndex - 1 : n - 1;
  const line = linePathSegments(points, solidEnd, NET_COLOR);
  const markers = series
    .map((point, index) =>
      marker(points[index].x, points[index].y, NET_COLOR, index === partialIndex,
        `${formatMonthTick(point.month)} · Cumulative net`, shekelPrecise.format(point.cumulative)),
    )
    .join("");

  const latest = values.at(-1);
  const direction = latest >= 0 ? "building" : "draining";
  const summary = `Running savings ${direction} to ${shekelPrecise.format(latest)} across ${n} months.`;
  const legend = legendMarkup([
    { label: "Cumulative net", color: NET_COLOR, shape: "area" },
    ...(partialIndex >= 0 ? [{ label: `${partialLabel} partial`, color: NET_COLOR, shape: "dash" }] : []),
  ]);

  return chartCard({
    prefix,
    eyebrow: "Trajectory",
    title: "Cumulative net / savings",
    summary,
    legend,
    defs: `
      <linearGradient id="${prefix}-fill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${NET_COLOR}" stop-opacity="0.28" />
        <stop offset="100%" stop-color="${NET_COLOR}" stop-opacity="0.02" />
      </linearGradient>
    `,
    body: `
      ${yGridMarkup(domain.ticks, yScale, formatCompactShekel)}
      <path class="chart-area" d="${areaPath}" fill="url(#${prefix}-fill)"></path>
      ${zeroLineMarkup(domain.min, yScale)}
      ${xLabelsMarkup(months, xCenter)}
      ${line}
      ${markers}
    `,
  });
}

function buildSavingsRateChart(series, months, partialIndex, partialLabel) {
  const prefix = "sav3";
  const n = series.length;
  const rates = series.map((point) => point.rate).filter((rate) => rate !== null);
  const domain = niceTicks(Math.min(0, ...rates), Math.max(0, ...rates, 0.1));
  const yScale = makeYScale(domain.min, domain.max);
  const bandW = PLOT_W / n;
  const xCenter = (index) => CHART.pad.left + bandW * (index + 0.5);

  const points = series.map((point, index) =>
    point.rate === null ? null : { x: xCenter(index), y: yScale(point.rate), index },
  );
  const line = gappedLineMarkup(points, partialIndex, NET_COLOR);
  const markers = series
    .map((point, index) => {
      if (point.rate === null) {
        return "";
      }
      const coord = points[index];
      return marker(coord.x, coord.y, NET_COLOR, index === partialIndex,
        `${formatMonthTick(point.month)} · Savings rate`, percentFormatter.format(point.rate));
    })
    .join("");

  const validRates = series.filter((point) => point.rate !== null);
  const latest = validRates.at(-1);
  const skipped = series.length - validRates.length;
  const summary = latest
    ? `Savings rate from ${percentFormatter.format(Math.min(...rates))} to ${percentFormatter.format(Math.max(...rates))}; latest ${percentFormatter.format(latest.rate)} in ${formatMonthTick(latest.month)}.${skipped ? ` ${skipped} month(s) with no income are skipped.` : ""}`
    : "Savings rate is unavailable — no month has recorded income.";
  const legend = legendMarkup([
    { label: "Savings rate", color: NET_COLOR, shape: "line" },
    ...(partialIndex >= 0 ? [{ label: `${partialLabel} partial`, color: NET_COLOR, shape: "dash" }] : []),
  ]);

  return chartCard({
    prefix,
    eyebrow: "Discipline",
    title: "Savings rate over time",
    summary,
    legend,
    body: `
      ${yGridMarkup(domain.ticks, yScale, formatPercentTick)}
      ${zeroLineMarkup(domain.min, yScale)}
      ${xLabelsMarkup(months, xCenter)}
      ${line}
      ${markers}
    `,
  });
}

function buildCategoryTrendChart(categorySeries, partialIndex, partialLabel) {
  const prefix = "cat4";
  const { months, categories } = categorySeries;
  const n = months.length;

  if (categories.length === 0) {
    return chartCard({
      prefix,
      eyebrow: "Composition",
      title: "Top category spending trend",
      summary: "No expense categories to chart yet.",
      legend: "",
      body: `<text class="chart-axis-label" x="${CHART.w / 2}" y="${CHART.h / 2}" text-anchor="middle">No expense data</text>`,
    });
  }

  const maxValue = Math.max(1, ...categories.flatMap((category) => category.values));
  const domain = niceTicks(0, maxValue);
  const yScale = makeYScale(domain.min, domain.max);
  const bandW = PLOT_W / n;
  const xCenter = (index) => CHART.pad.left + bandW * (index + 0.5);

  const lines = categories
    .map((category, categoryIndex) => {
      const color = CATEGORY_COLORS[categoryIndex % CATEGORY_COLORS.length];
      const points = category.values.map((value, index) => ({ x: xCenter(index), y: yScale(value) }));
      const solidEnd = partialIndex >= 0 ? partialIndex - 1 : n - 1;
      const line = linePathSegments(points, solidEnd, color);
      const markers = category.values
        .map((value, index) =>
          marker(points[index].x, points[index].y, color, index === partialIndex,
            `${formatMonthTick(months[index])} · ${category.name}`, shekelPrecise.format(value)),
        )
        .join("");
      return `<g class="chart-series">${line}${markers}</g>`;
    })
    .join("");

  const summary = `Top ${categories.length} expense categories by month: ${categories.map((category) => category.name).join(", ")}.`;
  const legend = legendMarkup(
    categories.map((category, index) => ({
      label: category.name,
      color: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
      shape: "line",
    })),
  );

  return chartCard({
    prefix,
    eyebrow: "Composition",
    title: "Top category spending trend",
    summary,
    legend,
    body: `
      ${yGridMarkup(domain.ticks, yScale, formatCompactShekel)}
      ${xLabelsMarkup(months, xCenter)}
      ${lines}
    `,
  });
}

/* ── Chart primitives ─────────────────────────────────────────────────────── */

function chartCard({ prefix, eyebrow, title, summary, legend, defs = "", body }) {
  const titleId = `${prefix}-title`;
  const descId = `${prefix}-desc`;
  return `
    <figure class="chart-card">
      <figcaption class="chart-caption">
        <div class="chart-caption__text">
          <p class="eyebrow">${escapeHtml(eyebrow)}</p>
          <h3 id="${titleId}">${escapeHtml(title)}</h3>
          <p class="chart-summary">${escapeHtml(summary)}</p>
        </div>
        ${legend}
      </figcaption>
      <div class="chart-figure">
        <svg viewBox="0 0 ${CHART.w} ${CHART.h}" preserveAspectRatio="xMidYMid meet" role="img"
          aria-labelledby="${titleId} ${descId}">
          <title id="${titleId}">${escapeHtml(title)}</title>
          <desc id="${descId}">${escapeHtml(summary)}</desc>
          <defs>${defs}</defs>
          ${body}
        </svg>
      </div>
    </figure>
  `;
}

function makeYScale(min, max) {
  const span = max - min || 1;
  return (value) => CHART.pad.top + PLOT_H * (1 - (value - min) / span);
}

function niceTicks(min, max, count = 4) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) {
    max = (Number.isFinite(max) ? max : 0) + 1;
    min = Number.isFinite(min) ? Math.min(min, max - 1) : max - 1;
  }
  const rawStep = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(Math.abs(rawStep) || 1));
  const normalized = rawStep / magnitude;
  let step;
  if (normalized < 1.5) step = 1;
  else if (normalized < 3) step = 2;
  else if (normalized < 7) step = 5;
  else step = 10;
  step *= magnitude;
  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.ceil(max / step) * step;
  const ticks = [];
  for (let value = niceMin; value <= niceMax + step * 0.5; value += step) {
    ticks.push(Math.round(value * 1e6) / 1e6);
  }
  return { min: niceMin, max: niceMax, ticks };
}

function yGridMarkup(ticks, yScale, formatter) {
  return ticks
    .map((tick) => {
      const y = yScale(tick).toFixed(1);
      return `
        <line class="chart-grid" x1="${CHART.pad.left}" y1="${y}" x2="${CHART.pad.left + PLOT_W}" y2="${y}"></line>
        <text class="chart-axis-label chart-axis-label--y" x="${CHART.pad.left - 12}" y="${y}"
          text-anchor="end" dominant-baseline="middle">${escapeHtml(formatter(tick))}</text>`;
    })
    .join("");
}

function xLabelsMarkup(months, xCenter) {
  const step = Math.max(1, Math.ceil(months.length / 9));
  const y = CHART.pad.top + PLOT_H + 24;
  return months
    .map((month, index) => {
      if (index % step !== 0 && index !== months.length - 1) {
        return "";
      }
      return `<text class="chart-axis-label" x="${xCenter(index).toFixed(1)}" y="${y}" text-anchor="middle">${escapeHtml(formatMonthTick(month))}</text>`;
    })
    .join("");
}

function zeroLineMarkup(domainMin, yScale) {
  if (domainMin >= 0) {
    return "";
  }
  const y = yScale(0).toFixed(1);
  return `<line class="chart-zero" x1="${CHART.pad.left}" y1="${y}" x2="${CHART.pad.left + PLOT_W}" y2="${y}"></line>`;
}

function linePathSegments(points, solidEnd, color) {
  if (points.length === 1) {
    return "";
  }
  const solid = points.slice(0, solidEnd + 1);
  const solidPath = solid.length > 1
    ? `<path class="chart-line" d="${polyline(solid)}" stroke="${color}"></path>`
    : "";
  let dashedPath = "";
  if (solidEnd < points.length - 1) {
    dashedPath = `<path class="chart-line chart-line--partial" d="${polyline(points.slice(solidEnd))}" stroke="${color}"></path>`;
  }
  return `${solidPath}${dashedPath}`;
}

function gappedLineMarkup(points, partialIndex, color) {
  const segments = [];
  let run = [];
  for (const point of points) {
    if (point === null) {
      if (run.length > 1) {
        segments.push(run);
      }
      run = [];
    } else {
      run.push(point);
    }
  }
  if (run.length > 1) {
    segments.push(run);
  }
  return segments
    .map((segment) => {
      const partial = partialIndex >= 0 && segment.at(-1).index === partialIndex && segment.length > 1;
      if (!partial) {
        return `<path class="chart-line" d="${polyline(segment)}" stroke="${color}"></path>`;
      }
      const solid = segment.slice(0, segment.length - 1);
      const dashed = segment.slice(segment.length - 2);
      return `${solid.length > 1 ? `<path class="chart-line" d="${polyline(solid)}" stroke="${color}"></path>` : ""}<path class="chart-line chart-line--partial" d="${polyline(dashed)}" stroke="${color}"></path>`;
    })
    .join("");
}

function polyline(points) {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(" ");
}

function marker(x, y, color, partial, title, value) {
  const cls = partial ? "chart-marker chart-marker--partial" : "chart-marker";
  return `<circle class="${cls}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="${partial ? "#ffffff" : color}" stroke="${color}" ${tip(title, value)}><title>${escapeHtml(`${title}: ${value}`)}</title></circle>`;
}

function hatchPattern(id, color) {
  return `
    <pattern id="${id}" width="6" height="6" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
      <rect width="6" height="6" fill="${color}" opacity="0.18"></rect>
      <line x1="0" y1="0" x2="0" y2="6" stroke="${color}" stroke-width="2.4"></line>
    </pattern>`;
}

function legendMarkup(items) {
  if (!items.length) {
    return "";
  }
  const entries = items
    .map((item) => {
      const swatch = legendSwatch(item);
      return `<span class="chart-legend__item">${swatch}<span>${escapeHtml(item.label)}</span></span>`;
    })
    .join("");
  return `<div class="chart-legend" aria-hidden="true">${entries}</div>`;
}

function legendSwatch(item) {
  const color = item.color || "var(--muted)";
  if (item.shape === "line") {
    return `<span class="chart-legend__swatch chart-legend__swatch--line" style="--legend:${color}"></span>`;
  }
  if (item.shape === "dash") {
    return `<span class="chart-legend__swatch chart-legend__swatch--dash" style="--legend:${color}"></span>`;
  }
  if (item.shape === "area") {
    return `<span class="chart-legend__swatch chart-legend__swatch--area" style="--legend:${color}"></span>`;
  }
  if (item.shape === "hatch") {
    return `<span class="chart-legend__swatch chart-legend__swatch--hatch"></span>`;
  }
  return `<span class="chart-legend__swatch" style="--legend:${color}"></span>`;
}

function tip(title, value) {
  return `data-tip-title="${escapeHtml(title)}" data-tip-value="${escapeHtml(value)}"`;
}

function setupChartTooltips() {
  if (chartTooltipReady || !elements.charts || !elements.chartTooltip) {
    return;
  }
  chartTooltipReady = true;
  const container = elements.charts;
  const tooltip = elements.chartTooltip;

  const show = (target, clientX, clientY) => {
    tooltip.innerHTML = `
      <span class="chart-tooltip__title">${escapeHtml(target.dataset.tipTitle)}</span>
      <span class="chart-tooltip__value">${escapeHtml(target.dataset.tipValue)}</span>`;
    tooltip.hidden = false;
    tooltip.setAttribute("aria-hidden", "false");
    positionTooltip(clientX, clientY);
  };
  const hide = () => {
    tooltip.hidden = true;
    tooltip.setAttribute("aria-hidden", "true");
  };

  container.addEventListener("pointerover", (event) => {
    const target = event.target.closest("[data-tip-title]");
    if (target) {
      show(target, event.clientX, event.clientY);
    }
  });
  container.addEventListener("pointermove", (event) => {
    if (!tooltip.hidden) {
      positionTooltip(event.clientX, event.clientY);
    }
  });
  container.addEventListener("pointerout", (event) => {
    if (event.target.closest("[data-tip-title]")) {
      hide();
    }
  });
  container.addEventListener("pointerleave", hide);
}

function positionTooltip(clientX, clientY) {
  const tooltip = elements.chartTooltip;
  const offset = 16;
  const rect = tooltip.getBoundingClientRect();
  let x = clientX + offset;
  let y = clientY + offset;
  if (x + rect.width > window.innerWidth - 8) {
    x = clientX - rect.width - offset;
  }
  if (y + rect.height > window.innerHeight - 8) {
    y = clientY - rect.height - offset;
  }
  tooltip.style.left = `${Math.max(8, x)}px`;
  tooltip.style.top = `${Math.max(8, y)}px`;
}

function formatCompactShekel(value) {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1000) {
    const thousands = abs / 1000;
    const digits = thousands >= 10 || Number.isInteger(thousands) ? 0 : 1;
    return `${sign}₪${thousands.toFixed(digits)}k`;
  }
  return `${sign}₪${Math.round(abs)}`;
}

function formatPercentTick(value) {
  return `${Math.round(value * 100)}%`;
}

function formatMonthTick(month) {
  const [year, monthNumber] = String(month).split("-").map(Number);
  if (!year || !monthNumber) {
    return month;
  }
  const label = new Intl.DateTimeFormat("en", { month: "short" }).format(new Date(year, monthNumber - 1, 1));
  return `${label} ’${String(year).slice(-2)}`;
}
