import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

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
