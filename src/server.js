import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  clearCache,
  getOlderMonths,
  getRecentMonths,
  normalizeMonth,
  readCache,
  writeCache,
} from "./cache.js";
import { buildDashboard } from "./insights.js";
import { getBudget, getTransactions } from "./riseupMcpClient.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "..", "public");
const port = Number(process.env.PORT || 3333);

let syncState = {
  running: false,
  mode: "idle",
  startedAt: null,
  finishedAt: null,
  error: null,
};

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host}`);

    if (url.pathname.startsWith("/api/")) {
      await handleApi(request, response, url);
      return;
    }

    await serveStatic(response, url.pathname);
  } catch (error) {
    sendJson(response, 500, {
      error: error.message,
    });
  }
});

server.listen(port, () => {
  console.log(`Budget Buddy is running at http://localhost:${port}`);
  void bootstrapSync();
});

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

  if (request.method === "GET" && url.pathname === "/api/dashboard") {
    const cache = await readCache();
    sendJson(response, 200, buildDashboard(cache));
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/sync") {
    const body = await readJsonBody(request);
    const result = await syncCache({
      mode: body.mode || "recent",
      months: Number(body.months || 2),
    });
    sendJson(response, 200, result);
    return;
  }

  sendJson(response, 404, { error: "Not found" });
}

async function bootstrapSync() {
  try {
    const cache = await readCache();
    const mode = Object.keys(cache.months).length === 0 ? "initial" : "recent";
    await syncCache({ mode, months: mode === "initial" ? 6 : 2 });
  } catch (error) {
    syncState = {
      ...syncState,
      running: false,
      mode: "idle",
      finishedAt: new Date().toISOString(),
      error: error.message,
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
      dashboard: buildDashboard(savedCache),
    };
  } catch (error) {
    syncState = {
      running: false,
      mode: "idle",
      startedAt: syncState.startedAt,
      finishedAt: new Date().toISOString(),
      error: error.message,
    };
    throw error;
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

async function serveStatic(response, requestedPath) {
  const safePath = requestedPath === "/" ? "/index.html" : requestedPath;
  const normalizedPath = path.normalize(safePath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(publicDir, normalizedPath);

  if (!filePath.startsWith(publicDir)) {
    sendJson(response, 403, { error: "Forbidden" });
    return;
  }

  try {
    const content = await fs.readFile(filePath);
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

  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(value));
}

function contentType(filePath) {
  if (filePath.endsWith(".html")) return "text/html; charset=utf-8";
  if (filePath.endsWith(".css")) return "text/css; charset=utf-8";
  if (filePath.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (filePath.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}
