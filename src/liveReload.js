import fs from "node:fs";

export const LIVE_RELOAD_ENV = "BUDGET_BUDDY_LIVE_RELOAD";
export const LIVE_RELOAD_PATH = "/__livereload";

const liveReloadScript = `<script>
(() => {
  if (!("EventSource" in window)) return;

  const source = new EventSource("${LIVE_RELOAD_PATH}");
  let disconnected = false;

  source.addEventListener("reload", () => location.reload());
  source.addEventListener("open", () => {
    if (disconnected) {
      location.reload();
    }
  });
  source.addEventListener("error", () => {
    disconnected = true;
  });
})();
</script>`;

export function isLiveReloadEnabled(env = process.env) {
  return env[LIVE_RELOAD_ENV] === "1";
}

export function maybeInjectLiveReloadScript(content, filePath, enabled) {
  if (!enabled || !isHtmlFile(filePath)) {
    return content;
  }

  const html = Buffer.isBuffer(content) ? content.toString("utf8") : String(content);
  const injected = injectLiveReloadScript(html);
  return Buffer.isBuffer(content) ? Buffer.from(injected, "utf8") : injected;
}

export function injectLiveReloadScript(html) {
  const closingBodyTag = /<\/body\s*>/i;
  if (!closingBodyTag.test(html)) {
    return `${html}\n${liveReloadScript}\n`;
  }

  return html.replace(closingBodyTag, (tag) => `${liveReloadScript}\n  ${tag}`);
}

export function createLiveReloadServer(options = {}) {
  const {
    publicDir,
    debounceMs = 100,
    watch = fs.watch,
    now = () => new Date().toISOString(),
    setTimer = setTimeout,
    clearTimer = clearTimeout,
    logError = console.error,
  } = options;

  const clients = new Set();
  let watcher = null;
  let reloadTimer = null;

  function start() {
    if (watcher) {
      return;
    }

    watcher = watch(publicDir, { recursive: true }, () => scheduleReload());
    watcher.unref?.();
    watcher.on?.("error", (error) => {
      logError(`Live reload watcher failed: ${error.message}`);
    });
  }

  function handleRequest(request, response) {
    response.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    response.write(": connected\n\n");

    clients.add(response);
    request.on?.("close", () => clients.delete(response));
    response.on?.("close", () => clients.delete(response));
  }

  function scheduleReload() {
    if (reloadTimer) {
      clearTimer(reloadTimer);
    }

    reloadTimer = setTimer(() => {
      reloadTimer = null;
      notifyReload();
    }, debounceMs);
    reloadTimer.unref?.();
  }

  function notifyReload() {
    const payload = `event: reload\ndata: ${now()}\n\n`;

    for (const client of clients) {
      if (client.destroyed || client.writableEnded) {
        clients.delete(client);
        continue;
      }

      try {
        client.write(payload);
      } catch {
        clients.delete(client);
      }
    }
  }

  function close() {
    if (reloadTimer) {
      clearTimer(reloadTimer);
      reloadTimer = null;
    }

    watcher?.close?.();
    watcher = null;

    for (const client of clients) {
      client.end?.();
    }
    clients.clear();
  }

  return {
    close,
    handleRequest,
    notifyReload,
    start,
    clientCount: () => clients.size,
  };
}

function isHtmlFile(filePath) {
  return filePath.toLowerCase().endsWith(".html");
}
