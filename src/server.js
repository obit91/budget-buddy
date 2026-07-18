import http from "node:http";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  LIVE_RELOAD_PATH,
  createLiveReloadServer,
  isLiveReloadEnabled,
  maybeInjectLiveReloadScript,
} from "./liveReload.js";
import {
  clearCache,
  getOlderMonths,
  getRecentMonths,
  normalizeMonth,
  readCache,
  writeCache,
} from "./cache.js";
import { buildDashboard } from "./insights.js";
import {
  applyExclusionChange,
  applyExclusionReset,
  readExclusions,
  validateExclusionRequest,
  validateExclusionResetRequest,
  writeExclusions,
} from "./exclusions.js";
import { getBudget, getTransactions, resetRiseUpClient, verifyRiseUpPat } from "./riseupMcpClient.js";
import { applyPatToEnv, persistPatToUserEnv } from "./patEnv.js";
import {
  addCustomInsightsAgent,
  getInsightsConfigSnapshot,
  getSelectedInsightsAgent,
  removeCustomInsightsAgent,
  selectInsightsAgent,
} from "./insightsConfig.js";
import { resolveInsightsRange } from "./insightsRange.js";
import { buildInsightsContext } from "./insightsContext.js";
import { runInsightsAgent } from "./insightsAgent.js";
import { buildInsightsPrompt, parseInsightsResponse } from "./insightsPrompt.js";
import { COPILOT_ANALYST_AGENT } from "./insightsBuiltins.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "..", "public");
const port = Number(process.env.PORT || 3333);
const loopbackHost = "127.0.0.1";
const liveReloadEnabled = isLiveReloadEnabled();
const liveReload = liveReloadEnabled ? createLiveReloadServer({ publicDir }) : null;
const allowedSyncModes = new Set(["initial", "recent", "older", "reset"]);
const maxSyncMonths = 12;
const maxPatLength = 4096;

let syncState = {
  running: false,
  mode: "idle",
  startedAt: null,
  finishedAt: null,
  error: null,
};

// Single in-flight guard for AI-insights generation: a second click while one is
// running gets a busy response rather than spawning a second agent child.
const insightsGenerationState = { running: false };

const server = http.createServer(async (request, response) => {
  try {
    const host = request.headers.host || `localhost:${port}`;
    const url = new URL(request.url, `http://${host}`);

    if (liveReload && url.pathname === LIVE_RELOAD_PATH) {
      if (!isTrustedLocalRequest(request)) {
        sendJson(response, 403, { error: "Forbidden" });
        return;
      }

      if (request.method !== "GET") {
        sendJson(response, 404, { error: "Not found" });
        return;
      }

      liveReload.handleRequest(request, response);
      return;
    }

    if (url.pathname.startsWith("/api/")) {
      if (!isTrustedLocalRequest(request)) {
        sendJson(response, 403, { error: "Forbidden" });
        return;
      }

      await handleApi(request, response, url);
      return;
    }

    await serveStatic(response, url.pathname);
  } catch (error) {
    console.error(error);
    sendError(response, error);
  }
});

export async function startServer() {
  return new Promise((resolve, reject) => {
    const cleanupStartupListeners = () => {
      server.off("error", handleListenError);
      server.off("listening", handleListening);
    };
    const handleListenError = (error) => {
      cleanupStartupListeners();
      reject(formatListenError(error));
    };
    const handleListening = () => {
      cleanupStartupListeners();
      liveReload?.start();
      console.log(`Budget Buddy is running at http://${loopbackHost}:${port}`);
      void bootstrapSync();
      resolve();
    };

    server.once("error", handleListenError);
    server.once("listening", handleListening);

    try {
      server.listen(port, loopbackHost);
    } catch (error) {
      handleListenError(error);
    }
  });
}

function formatListenError(error) {
  if (error?.code === "EADDRINUSE") {
    const examplePort = port === 3334 ? 3335 : 3334;
    return new Error(
      `Port ${port} is already in use. Another Budget Buddy instance may already be running. Stop it, or set PORT to a free port (for example: PORT=${examplePort}) and try again.`,
      { cause: error },
    );
  }

  const code = typeof error?.code === "string" ? `${error.code}: ` : "";
  const message = error?.message || "Unknown listen error.";
  return new Error(`Could not start Budget Buddy on port ${port}. ${code}${message}`, {
    cause: error,
  });
}

async function handleApi(request, response, url) {
  if (request.method === "GET" && url.pathname === "/api/status") {
    const cache = await readCache();
    sendJson(response, 200, {
      sync: syncState,
      cache: {
        updatedAt: cache.updatedAt,
        months: Object.keys(cache.months).sort().reverse(),
      },
      hasRiseUpPat: Boolean(process.env.RISEUP_PAT),
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/pat-status") {
    const status = await handlePatStatus();
    sendJson(response, 200, status);
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/pat") {
    const body = await readJsonBody(request);
    const result = await handlePatSubmission(body);

    // On a fresh successful login, kick off the initial data sync in the
    // background so the dashboard is populated out of the box. The client was
    // already reset with the new token in handlePatSubmission, and the frontend
    // polls /api/status, so it will surface progress and then the data. Any
    // stale error from a boot-time sync (when the token was still missing or
    // broken) is cleared as this run flips syncState back to running.
    if (result.body && result.body.ok && result.body.state === "valid") {
      void bootstrapSync();
    }

    sendJson(response, result.status, result.body);
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/dashboard") {
    const [cache, exclusions] = await Promise.all([readCache(), readExclusions()]);
    sendJson(response, 200, buildDashboard(cache, exclusions));
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/exclusions") {
    const body = await readJsonBody(request);
    const change = validateExclusionRequest(body);
    const currentExclusions = await readExclusions();
    const nextExclusions = applyExclusionChange(currentExclusions, change);
    const savedExclusions = await writeExclusions(nextExclusions);
    const cache = await readCache();
    sendJson(response, 200, buildDashboard(cache, savedExclusions));
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/exclusions/reset") {
    const body = await readJsonBody(request);
    const resetRequest = validateExclusionResetRequest(body);
    const currentExclusions = await readExclusions();
    const nextExclusions = applyExclusionReset(currentExclusions, resetRequest);
    const savedExclusions = await writeExclusions(nextExclusions);
    const cache = await readCache();
    sendJson(response, 200, buildDashboard(cache, savedExclusions));
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/sync") {
    const body = await readJsonBody(request);
    const syncRequest = validateSyncRequest(body);
    const result = await syncCache(syncRequest);
    sendJson(response, 200, result);
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/insights/config") {
    const config = await handleInsightsConfigGet();
    sendJson(response, 200, config);
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/insights/config") {
    const body = await readJsonBody(request);
    const config = await handleInsightsConfigAction(body);
    sendJson(response, 200, config);
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/insights/generate") {
    const body = await readJsonBody(request);
    const result = await handleInsightsGenerate(body);
    sendJson(response, result.status, result.body);
    return;
  }

  sendJson(response, 404, { error: "Not found" });
}

async function bootstrapSync() {
  try {
    const cache = await readCache();
    const mode = Object.keys(cache.months).length === 0 ? "initial" : "recent";
    await syncCache({ mode, months: mode === "initial" ? 6 : 2 });
  } catch {
    syncState = {
      ...syncState,
      running: false,
      mode: "idle",
      finishedAt: new Date().toISOString(),
      error: "Sync failed. Check RiseUp MCP setup and server logs.",
    };
  }
}

async function syncCache({ mode, months }) {
  if (syncState.running) {
    return { ok: false, sync: syncState, message: "Sync is already running." };
  }

  syncState = {
    running: true,
    mode,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
  };

  try {
    if (mode === "reset") {
      await clearCache();
    }

    const cache = await readCache();
    const targetMonths = selectMonths(cache, mode, months);

    for (const month of targetMonths) {
      const normalizedMonth = normalizeMonth(month);
      const [budget, transactionsResult] = await Promise.all([
        getBudget(normalizedMonth),
        getTransactions(normalizedMonth),
      ]);

      cache.months[normalizedMonth] = {
        month: normalizedMonth,
        fetchedAt: new Date().toISOString(),
        budget,
        transactions: transactionsResult.transactions || [],
      };

      await writeCache(cache);
    }

    const savedCache = await writeCache(cache);
    const exclusions = await readExclusions();
    syncState = {
      running: false,
      mode: "idle",
      startedAt: syncState.startedAt,
      finishedAt: new Date().toISOString(),
      error: null,
    };

    return {
      ok: true,
      sync: syncState,
      months: targetMonths,
      dashboard: buildDashboard(savedCache, exclusions),
    };
  } catch (error) {
    console.error(error);
    syncState = {
      running: false,
      mode: "idle",
      startedAt: syncState.startedAt,
      finishedAt: new Date().toISOString(),
      error: "Sync failed. Check RiseUp MCP setup and server logs.",
    };
    throw new Error("Sync failed.");
  }
}

function selectMonths(cache, mode, months) {
  if (mode === "initial" || mode === "reset") {
    return getRecentMonths(months || 6);
  }

  if (mode === "older") {
    return getOlderMonths(cache, months || 3);
  }

  return getRecentMonths(months || 2);
}

export function validateSyncRequest(body = {}) {
  const mode = typeof body.mode === "string" && body.mode ? body.mode : "recent";
  if (!allowedSyncModes.has(mode)) {
    const error = new Error("Invalid sync mode.");
    error.statusCode = 400;
    throw error;
  }

  const defaultMonths = mode === "initial" || mode === "reset" ? 6 : mode === "older" ? 3 : 2;
  const numericMonths = Number(body.months ?? defaultMonths);
  const integerMonths = Number.isFinite(numericMonths) ? Math.trunc(numericMonths) : defaultMonths;
  const months = Math.min(Math.max(integerMonths, 1), maxSyncMonths);

  return { mode, months };
}

export function validatePatInput(body = {}) {
  const raw = body && typeof body === "object" ? body.pat : undefined;
  if (typeof raw !== "string") {
    const error = new Error("A RiseUp token is required.");
    error.statusCode = 400;
    throw error;
  }

  const pat = raw.trim();
  if (pat === "") {
    const error = new Error("A RiseUp token is required.");
    error.statusCode = 400;
    throw error;
  }

  if (pat.length > maxPatLength) {
    const error = new Error("That RiseUp token is not valid.");
    error.statusCode = 400;
    throw error;
  }

  return pat;
}

export async function handlePatStatus(deps = {}) {
  const { verify = verifyRiseUpPat, env = process.env } = deps;
  const { state, detail } = await verify();

  const status = {
    configured: Boolean(env.RISEUP_PAT),
    valid: state === "valid",
    state,
  };

  if (typeof detail === "string" && detail.trim() !== "") {
    status.detail = detail.trim();
  }

  return status;
}

export async function handlePatSubmission(body, deps = {}) {
  const {
    verify = verifyRiseUpPat,
    persist = persistPatToUserEnv,
    applyEnv = applyPatToEnv,
    resetClient = resetRiseUpClient,
  } = deps;

  const pat = validatePatInput(body);
  const { state, detail } = await verify({ pat });

  if (state === "valid") {
    // Make the running process (and the MCP child it will spawn) use the token
    // immediately, then persist it as the user's RISEUP_PAT env var so it
    // survives restarts. The env var is the single source of truth.
    applyEnv(pat);
    await resetClient();

    let warning = "";
    try {
      await persist(pat);
    } catch (error) {
      warning =
        "Verified and active for this session, but couldn't save RISEUP_PAT to your user " +
        `environment (${error.message}). You'll need to re-enter it in the setup screen after a ` +
        "restart.";
    }

    const responseBody = { ok: true, state: "valid" };
    if (warning) {
      responseBody.warning = warning;
    }
    return { status: 200, body: responseBody };
  }

  const resolvedState = state === "invalid" ? "invalid" : "error";
  const responseBody = {
    ok: false,
    state: resolvedState,
    message:
      resolvedState === "invalid"
        ? "That RiseUp token did not work. Check it and try again."
        : "Could not verify the RiseUp token right now. Try again shortly.",
  };

  if (typeof detail === "string" && detail.trim() !== "") {
    responseBody.log = detail.trim();
  }

  return { status: 200, body: responseBody };
}

export async function handleInsightsConfigGet(deps = {}) {
  const { getSnapshot = getInsightsConfigSnapshot, env = process.env } = deps;
  return getSnapshot(env, deps);
}

export async function handleInsightsConfigAction(body = {}, deps = {}) {
  const {
    selectAgent = selectInsightsAgent,
    addAgent = addCustomInsightsAgent,
    removeAgent = removeCustomInsightsAgent,
    getSnapshot = getInsightsConfigSnapshot,
    env = process.env,
  } = deps;

  const action = typeof body?.action === "string" ? body.action.trim().toLowerCase() : "";

  if (action === "select") {
    await selectAgent(body.agent);
  } else if (action === "add") {
    await addAgent(body);
  } else if (action === "remove") {
    await removeAgent(body.id);
  } else {
    const error = new Error("Invalid insights config action.");
    error.statusCode = 400;
    throw error;
  }

  return getSnapshot(env, deps);
}

export async function handleInsightsGenerate(body, deps = {}) {
  const {
    getSelectedAgent = getSelectedInsightsAgent,
    loadCache = readCache,
    loadExclusions = readExclusions,
    resolveRange = resolveInsightsRange,
    buildContext = buildInsightsContext,
    buildPrompt = buildInsightsPrompt,
    runAgent = runInsightsAgent,
    parseResponse = parseInsightsResponse,
    now = () => new Date().toISOString(),
    state = insightsGenerationState,
    env = process.env,
  } = deps;

  if (body?.consent !== true) {
    return {
      status: 400,
      body: {
        state: "consent_required",
        error: "consent_required",
        message: "AI insights generation requires consent.",
      },
    };
  }

  const agent = await getSelectedAgent(env, deps);
  if (!agent) {
    return {
      status: 200,
      body: {
        state: "not_configured",
        generatedAt: now(),
        range: null,
        agent: null,
        insights: [],
        raw: "",
        message: "No AI insights agent is configured yet.",
      },
    };
  }

  if (!agent.available) {
    return {
      status: 200,
      body: {
        state: "agent_unavailable",
        generatedAt: now(),
        range: null,
        agent: formatInsightsAgentForResponse(agent),
        insights: [],
        raw: "",
        message: unavailableAgentMessage(agent),
      },
    };
  }

  let range;
  try {
    range = resolveRange(body?.range);
  } catch (error) {
    if (error && error.code === "INVALID_RANGE") {
      return {
        status: 400,
        body: {
          state: "invalid_range",
          generatedAt: now(),
          range: null,
          agent: formatInsightsAgentForResponse(agent),
          insights: [],
          raw: "",
          message: "The requested date range is not valid.",
        },
      };
    }
    throw error;
  }

  // Single in-flight guard: the check + set below run synchronously with no
  // await between them, so a concurrent request cannot slip past.
  if (state.running) {
    return {
      status: 409,
      body: {
        state: "busy",
        generatedAt: now(),
        range: { start: range.start, end: range.end, label: range.label },
        agent: formatInsightsAgentForResponse(agent),
        insights: [],
        raw: "",
        message: "An insights generation is already running. Try again shortly.",
      },
    };
  }
  state.running = true;

  try {
    const [cache, exclusions] = await Promise.all([loadCache(), loadExclusions()]);
    const context = buildContext(cache, exclusions, range);
    const prompt = buildPrompt(context);
    const runnableAgent = withInsightsGenerationArgs(agent, body?.model);
    const result = await runAgent(runnableAgent, prompt);
    const generatedAt = now();
    const envelopeRange = { start: range.start, end: range.end, label: range.label };

    if (result.state !== "ok") {
      return {
        status: 200,
        body: {
          state: result.state,
          generatedAt,
          range: envelopeRange,
          agent: formatInsightsAgentForResponse(agent),
          insights: [],
          raw: "",
          message: result.message,
        },
      };
    }

    const parsed = parseResponse(result.stdout);
    return {
      status: 200,
      body: {
        state: "ok",
        generatedAt,
        range: envelopeRange,
        agent: formatInsightsAgentForResponse(agent),
        insights: parsed.insights,
        raw: parsed.raw,
      },
    };
  } finally {
    state.running = false;
  }
}

function withInsightsGenerationArgs(agent, requestedModel) {
  if (!isBuiltInAgentWithModels(agent)) {
    return agent;
  }

  const args = [...(Array.isArray(agent.args) ? agent.args : [])];
  if (isBuiltInCopilotAgent(agent)) {
    args.push("--agent", COPILOT_ANALYST_AGENT);
  }

  const model = resolveInsightsAgentModel(agent, requestedModel);
  if (model) {
    args.push("--model", model);
  }

  return { ...agent, args };
}

function resolveInsightsAgentModel(agent, requestedModel) {
  if (typeof requestedModel !== "string") {
    return null;
  }

  const models = Array.isArray(agent?.models) ? agent.models : [];
  const match = models.find((model) => model.id === requestedModel);
  const defaultModel = agent.defaultModel || models[0]?.id || null;
  if (!match || match.id === "auto" || match.id === defaultModel) {
    return null;
  }

  return match.id;
}

function isBuiltInAgentWithModels(agent) {
  return agent?.builtin === true && Array.isArray(agent.models) && agent.models.length > 0;
}

function isBuiltInCopilotAgent(agent) {
  return agent?.id === "copilot" && agent.builtin === true;
}

function formatInsightsAgentForResponse(agent) {
  return withPublicModelOptions({
    id: agent.id,
    label: agent.label,
    builtin: Boolean(agent.builtin),
    argvPrompt: Boolean(agent.argvPrompt),
    fullPermissions: Boolean(agent.fullPermissions),
    available: Boolean(agent.available),
  }, agent);
}

function withPublicModelOptions(publicAgent, sourceAgent) {
  if (!isBuiltInAgentWithModels(sourceAgent)) {
    return publicAgent;
  }

  return {
    ...publicAgent,
    models: sourceAgent.models.map((model) => ({ id: model.id, label: model.label })),
    defaultModel: sourceAgent.defaultModel || sourceAgent.models[0]?.id || null,
  };
}

function unavailableAgentMessage(agent) {
  if (agent.unavailableReason === "copilot_not_installed" || agent.id === "copilot") {
    return "GitHub Copilot CLI isn't installed. Install it with: npm install -g @github/copilot";
  }
  if (agent.unavailableReason === "claude_not_installed" || agent.id === "claude") {
    return "Claude CLI isn't installed. Install Claude Code and ensure the claude command is on PATH.";
  }
  return "The selected insights agent is not available. Check that it is installed and try again.";
}

export function isTrustedLocalRequest(request) {
  return isAllowedHost(request.headers.host) && isAllowedOrigin(request.headers.origin);
}

export function isAllowedHost(hostHeader) {
  if (!hostHeader || typeof hostHeader !== "string") {
    return false;
  }

  try {
    const { hostname } = new URL(`http://${hostHeader}`);
    return isLoopbackHostname(hostname);
  } catch {
    return false;
  }
}

export function isAllowedOrigin(originHeader) {
  if (!originHeader) {
    return true;
  }

  if (typeof originHeader !== "string" || originHeader === "null") {
    return false;
  }

  try {
    const { hostname } = new URL(originHeader);
    return isLoopbackHostname(hostname);
  } catch {
    return false;
  }
}

function isLoopbackHostname(hostname) {
  const normalized = hostname.toLowerCase();
  if (normalized === "localhost" || normalized === "::1" || normalized === "[::1]") {
    return true;
  }

  if (net.isIP(normalized) === 4) {
    return normalized.startsWith("127.");
  }

  return false;
}

async function serveStatic(response, requestedPath) {
  const safePath = requestedPath === "/" ? "/index.html" : requestedPath;
  const normalizedPath = path.normalize(safePath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(publicDir, normalizedPath);

  if (!filePath.startsWith(publicDir)) {
    sendJson(response, 403, { error: "Forbidden" });
    return;
  }

  try {
    let content = await fs.readFile(filePath);
    if (liveReloadEnabled) {
      content = maybeInjectLiveReloadScript(content, filePath, true);
    }
    response.writeHead(200, {
      "Content-Type": contentType(filePath),
      "Cache-Control": "no-store",
    });
    response.end(content);
  } catch (error) {
    if (error.code === "ENOENT") {
      sendJson(response, 404, { error: "Not found" });
      return;
    }

    throw error;
  }
}

async function readJsonBody(request) {
  const chunks = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Invalid JSON body.");
    error.statusCode = 400;
    throw error;
  }
}

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(value));
}

function sendError(response, error) {
  const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
  const message = statusCode >= 500 ? "Request failed." : error.message;
  sendJson(response, statusCode, { error: message });
}

function contentType(filePath) {
  if (filePath.endsWith(".html")) return "text/html; charset=utf-8";
  if (filePath.endsWith(".css")) return "text/css; charset=utf-8";
  if (filePath.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (filePath.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer().catch((error) => {
    console.error(`Budget Buddy could not start: ${error.message}`);
    process.exitCode = 1;
  });
}
