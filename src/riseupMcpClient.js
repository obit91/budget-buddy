import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const DEFAULT_VERIFY_TIMEOUT_MS = 8000;

let clientPromise;

async function getClient() {
  if (!clientPromise) {
    clientPromise = connectClient().catch((error) => {
      clientPromise = undefined;
      throw error;
    });
  }

  return clientPromise;
}

export async function resetRiseUpClient() {
  const pending = clientPromise;
  clientPromise = undefined;

  if (!pending) {
    return;
  }

  try {
    const client = await pending;
    await client.close();
  } catch {
    // A failed or already-closed client needs no further cleanup.
  }
}

async function connectClient() {
  const client = new Client({
    name: "budget-buddy-local-web",
    version: "0.1.0",
  });

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [require.resolve("@riseup-oss/mcp/dist/index.js")],
    env: buildRiseUpMcpEnv(process.env),
  });

  await client.connect(transport);
  return client;
}

export async function getBudget(month) {
  const budget = await callRiseUpTool("get_budget", { date: month });
  return validateBudgetResponse(budget);
}

export async function getTransactions(month) {
  const transactions = await callRiseUpTool("get_transactions", { cashflowMonth: month });
  return validateTransactionsResponse(transactions);
}

export async function verifyRiseUpPat(options = {}) {
  const {
    pat = process.env.RISEUP_PAT,
    timeoutMs = DEFAULT_VERIFY_TIMEOUT_MS,
    probe = defaultVerifyProbe,
  } = options;

  if (typeof pat !== "string" || pat.trim() === "") {
    return { state: "missing" };
  }

  const token = pat.trim();
  const controller = new AbortController();
  let timedOut = false;
  let timer;

  if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }

  try {
    await probe(token, controller.signal);
    return { state: "valid" };
  } catch (error) {
    const state = timedOut ? "error" : classifyVerifyError(error);
    const detail = redactToken(verifyErrorDetail(error, timedOut, timeoutMs), token);
    return detail ? { state, detail } : { state };
  } finally {
    clearTimeout(timer);
  }
}

// Builds a human-readable log line describing why verification failed, so the
// gate can show the user something more actionable than a generic message.
function verifyErrorDetail(error, timedOut, timeoutMs) {
  if (timedOut) {
    const ms = Number.isFinite(timeoutMs) ? Math.round(timeoutMs) : DEFAULT_VERIFY_TIMEOUT_MS;
    return `RiseUp MCP did not respond within ${ms} ms. The service may be unreachable or slow.`;
  }

  if (error && typeof error.detail === "string" && error.detail.trim() !== "") {
    return error.detail.trim();
  }

  if (error && typeof error.message === "string" && error.message.trim() !== "") {
    return error.message.trim();
  }

  return "";
}

// Defensive redaction: the MCP error text should never echo the token, but if
// it ever did we must not surface it in the connection log or an API response.
function redactToken(text, token) {
  if (typeof text !== "string" || text === "") {
    return "";
  }

  if (typeof token === "string" && token !== "") {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return text.replace(new RegExp(escaped, "g"), "***");
  }

  return text;
}

async function defaultVerifyProbe(pat, signal) {
  const client = new Client({
    name: "budget-buddy-pat-verify",
    version: "0.1.0",
  });

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [require.resolve("@riseup-oss/mcp/dist/index.js")],
    env: buildRiseUpMcpEnv({ ...process.env, RISEUP_PAT: pat }),
  });

  const abortTeardown = () => {
    void closeQuietly(client);
  };

  if (signal) {
    if (signal.aborted) {
      await closeQuietly(client);
      throw new Error("RiseUp MCP verification aborted.");
    }
    signal.addEventListener("abort", abortTeardown, { once: true });
  }

  try {
    await client.connect(transport);
    const response = await client.callTool(
      { name: "get_budget", arguments: { date: currentCashflowMonth() } },
      undefined,
      signal ? { signal } : undefined,
    );

    if (response && response.isError) {
      const text = extractText(response);
      const error = new Error("RiseUp MCP verification call failed.");
      error.verifyState = looksLikeAuthFailure(text) ? "invalid" : "error";
      error.detail = text;
      throw error;
    }
  } finally {
    if (signal) {
      signal.removeEventListener("abort", abortTeardown);
    }
    await closeQuietly(client);
  }
}

function classifyVerifyError(error) {
  if (error && error.verifyState === "invalid") {
    return "invalid";
  }

  if (error && typeof error.message === "string" && looksLikeAuthFailure(error.message)) {
    return "invalid";
  }

  return "error";
}

function looksLikeAuthFailure(text) {
  if (typeof text !== "string" || text === "") {
    return false;
  }

  return /unauthor|forbidden|invalid\s*(?:pat|token|credential)|(?:pat|token|credential)\s*(?:is\s*)?invalid|permission|\b401\b|\b403\b|authenticat|not\s+authorized|access\s+denied/i.test(
    text,
  );
}

async function closeQuietly(client) {
  try {
    await client.close();
  } catch {
    // Best-effort teardown; verification never depends on a clean close.
  }
}

function currentCashflowMonth(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

async function callRiseUpTool(name, args) {
  const client = await getClient();
  const response = await client.callTool({ name, arguments: args });

  if (response.isError) {
    throw new Error(`RiseUp MCP tool "${name}" failed.`);
  }

  return parseToolResponse(response);
}

export function parseToolResponse(response) {
  const text = extractText(response);
  if (!text) {
    throw new Error("RiseUp MCP returned an empty response.");
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error("RiseUp MCP returned malformed JSON.");
  }
}

function extractText(response) {
  if (!Array.isArray(response.content)) {
    return "";
  }

  return response.content
    .filter((item) => item.type === "text" && typeof item.text === "string")
    .map((item) => item.text)
    .join("\n")
    .trim();
}

export function validateBudgetResponse(budget) {
  if (!budget || typeof budget !== "object" || Array.isArray(budget)) {
    throw new Error("RiseUp MCP returned an invalid budget response.");
  }

  if ("envelopes" in budget && !Array.isArray(budget.envelopes)) {
    throw new Error("RiseUp MCP returned an invalid budget envelope list.");
  }

  return budget;
}

export function validateTransactionsResponse(result) {
  if (!result || typeof result !== "object" || !Array.isArray(result.transactions)) {
    throw new Error("RiseUp MCP returned an invalid transactions response.");
  }

  for (const transaction of result.transactions) {
    if (!transaction || typeof transaction !== "object" || Array.isArray(transaction)) {
      throw new Error("RiseUp MCP returned an invalid transaction item.");
    }
  }

  return result;
}

export function buildRiseUpMcpEnv(sourceEnv = process.env) {
  const allowedNames = [
    "RISEUP_PAT",
    "RISEUP_API_BASE",
    "PATH",
    "Path",
    "PATHEXT",
    "SystemRoot",
    "WINDIR",
    "TEMP",
    "TMP",
    "HOME",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "npm_config_cache",
    "npm_config_prefix",
    "npm_config_userconfig",
  ];
  const env = {};

  for (const name of allowedNames) {
    if (typeof sourceEnv[name] === "string") {
      env[name] = sourceEnv[name];
    }
  }

  return env;
}
