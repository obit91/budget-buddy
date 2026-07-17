import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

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
    command: "npx",
    args: ["-y", "@riseup-oss/mcp@0.2.0"],
    env: process.env,
  });

  await client.connect(transport);
  return client;
}

export async function getBudget(month) {
  return callRiseUpTool("get_budget", { date: month });
}

export async function getTransactions(month) {
  return callRiseUpTool("get_transactions", { cashflowMonth: month });
}

async function callRiseUpTool(name, args) {
  const client = await getClient();
  const response = await client.callTool({ name, arguments: args });

  if (response.isError) {
    throw new Error(extractText(response) || `RiseUp MCP tool "${name}" failed.`);
  }

  return parseToolResponse(response);
}

function parseToolResponse(response) {
  const text = extractText(response);
  if (!text) {
    return response;
  }

  try {
    return JSON.parse(text);
  } catch {
    return { text };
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
