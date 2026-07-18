import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  LIVE_RELOAD_ENV,
  createLiveReloadServer,
  isLiveReloadEnabled,
  maybeInjectLiveReloadScript,
} from "../src/liveReload.js";

test("live reload is enabled only by the explicit dev env flag", () => {
  assert.equal(isLiveReloadEnabled({}), false);
  assert.equal(isLiveReloadEnabled({ [LIVE_RELOAD_ENV]: "0" }), false);
  assert.equal(isLiveReloadEnabled({ [LIVE_RELOAD_ENV]: "false" }), false);
  assert.equal(isLiveReloadEnabled({ [LIVE_RELOAD_ENV]: "1" }), true);
});

test("live reload injection is inert when disabled", () => {
  const original = Buffer.from("<!doctype html><body><h1>Budget Buddy</h1></body>");
  const result = maybeInjectLiveReloadScript(original, "index.html", false);

  assert.equal(result, original);
  assert.equal(result.toString("utf8").includes("/__livereload"), false);
});

test("live reload injects the EventSource script into HTML only when enabled", () => {
  const html = "<!doctype html><body><h1>Budget Buddy</h1></body>";
  const result = maybeInjectLiveReloadScript(html, "index.html", true);

  assert.match(result, /new EventSource\("\/__livereload"\)/);
  assert.match(result, /location\.reload\(\)/);
  assert.ok(result.indexOf("/__livereload") < result.toLowerCase().indexOf("</body>"));
  assert.equal(maybeInjectLiveReloadScript("body {}", "styles.css", true), "body {}");
});

test("live reload SSE streams debounced reload events from watched public files", () => {
  const request = new EventEmitter();
  const response = new EventEmitter();
  const chunks = [];
  const headers = {};
  let statusCode = null;
  let watchOptions = null;
  let watchListener = null;
  let clearedTimers = 0;
  let timerCallback = null;

  response.writeHead = (status, nextHeaders) => {
    statusCode = status;
    Object.assign(headers, nextHeaders);
  };
  response.write = (chunk) => {
    chunks.push(String(chunk));
    return true;
  };
  response.end = () => {};

  const liveReload = createLiveReloadServer({
    publicDir: "public",
    watch: (_publicDir, options, listener) => {
      watchOptions = options;
      watchListener = listener;
      return {
        close() {},
        on() {},
        unref() {},
      };
    },
    setTimer: (callback) => {
      timerCallback = callback;
      return { unref() {} };
    },
    clearTimer: () => {
      clearedTimers += 1;
    },
    now: () => "2026-07-18T23:22:36+03:00",
  });

  liveReload.start();
  liveReload.handleRequest(request, response);

  assert.deepEqual(watchOptions, { recursive: true });
  assert.equal(statusCode, 200);
  assert.equal(headers["Content-Type"], "text/event-stream; charset=utf-8");
  assert.equal(liveReload.clientCount(), 1);
  assert.deepEqual(chunks, [": connected\n\n"]);

  watchListener("change", "index.html");
  watchListener("rename", "styles.css");
  assert.equal(clearedTimers, 1);

  timerCallback();
  assert.equal(chunks.at(-1), "event: reload\ndata: 2026-07-18T23:22:36+03:00\n\n");

  request.emit("close");
  assert.equal(liveReload.clientCount(), 0);
});
