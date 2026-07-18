import test from "node:test";
import assert from "node:assert/strict";
import { buildInsightsAgentEnv, runInsightsAgent } from "../src/insightsAgent.js";
import { parseInsightsResponse } from "../src/insightsPrompt.js";

// A tiny cross-platform "agent": it reads the whole prompt from stdin and writes
// canned JSON insights to stdout, echoing back both the prompt it received and
// whether RISEUP_PAT leaked into its environment. No network is involved.
const echoAgentScript =
  "let d='';" +
  "process.stdin.on('data',(c)=>{d+=c;});" +
  "process.stdin.on('end',()=>{" +
  "process.stdout.write(JSON.stringify({" +
  "insights:[{title:'t',body:'b'}]," +
  "pat:process.env.RISEUP_PAT||null," +
  "prompt:d" +
  "}));" +
  "});";

const argvEchoAgentScript =
  "let d='';" +
  "process.stdin.on('data',(c)=>{d+=c;});" +
  "process.stdin.on('end',()=>{" +
  "process.stdout.write(JSON.stringify({" +
  "argv:process.argv.slice(1)," +
  "stdin:d" +
  "}));" +
  "});";

test("runInsightsAgent uses stdin when args have no prompt placeholder and keeps RISEUP_PAT away from the child", async (t) => {
  const originalPat = process.env.RISEUP_PAT;
  process.env.RISEUP_PAT = "fake-pat-should-not-leak";
  t.after(() => {
    if (originalPat === undefined) {
      delete process.env.RISEUP_PAT;
    } else {
      process.env.RISEUP_PAT = originalPat;
    }
  });

  const config = {
    command: process.execPath,
    args: ["-e", echoAgentScript],
    timeoutMs: 30000,
  };
  const prompt = "PROMPT-\u05e2-CONTENT";

  const result = await runInsightsAgent(config, prompt);
  assert.equal(result.state, "ok");

  const payload = JSON.parse(result.stdout);
  // stdin -> child -> stdout round-trips the exact prompt.
  assert.equal(payload.prompt, prompt);
  // The RiseUp PAT set on the parent is NOT visible to the insights agent.
  assert.equal(payload.pat, null);

  const parsed = parseInsightsResponse(result.stdout);
  assert.deepEqual(parsed.insights, [{ title: "t", body: "b" }]);
});

test("runInsightsAgent substitutes a {prompt} arg placeholder and does not write the prompt to stdin", async () => {
  const config = {
    command: process.execPath,
    args: ["-e", argvEchoAgentScript, "PROMPT_ARG={prompt}", "literal"],
    timeoutMs: 30000,
  };
  const prompt = "PROMPT-ARGV-\u05e2-CONTENT";

  const result = await runInsightsAgent(config, prompt);
  assert.equal(result.state, "ok");

  const payload = JSON.parse(result.stdout);
  assert.ok(payload.argv.includes(`PROMPT_ARG=${prompt}`));
  assert.ok(payload.argv.includes("literal"));
  assert.equal(payload.stdin, "");
});

test("runInsightsAgent returns timeout and kills a hung child", async () => {
  const config = {
    command: process.execPath,
    args: ["-e", "setTimeout(() => {}, 100000);"],
    timeoutMs: 400,
  };

  const result = await runInsightsAgent(config, "prompt");
  assert.equal(result.state, "timeout");
  assert.match(result.message, /timed out/i);
});

test("runInsightsAgent returns agent_error on a nonzero exit", async () => {
  const config = {
    command: process.execPath,
    args: ["-e", "process.exit(3);"],
    timeoutMs: 30000,
  };

  const result = await runInsightsAgent(config, "prompt");
  assert.equal(result.state, "agent_error");
  assert.doesNotMatch(result.message, /exit|3/i); // generic; does not leak the exit code.
});

test("runInsightsAgent returns agent_error when the command does not exist", async () => {
  const config = {
    command: "budget-buddy-nonexistent-agent-xyz",
    args: [],
    timeoutMs: 30000,
  };

  const result = await runInsightsAgent(config, "prompt");
  assert.equal(result.state, "agent_error");
});

test("runInsightsAgent caps stdout at ~1MB and still returns ok", async () => {
  const config = {
    command: process.execPath,
    args: ["-e", "process.stdout.write('x'.repeat(2000000));"],
    timeoutMs: 30000,
  };

  const result = await runInsightsAgent(config, "prompt");
  assert.equal(result.state, "ok");
  assert.ok(result.stdout.length > 0);
  assert.ok(result.stdout.length <= 1_000_000);
});

test("buildInsightsAgentEnv excludes RISEUP_PAT and other secrets but keeps PATH", () => {
  const env = buildInsightsAgentEnv({
    RISEUP_PAT: "secret",
    RISEUP_API_BASE: "https://example.test",
    npm_config_userconfig: "/home/user/.npmrc",
    BUDGET_BUDDY_CACHE_DIR: "/home/user/.budget-buddy/cache",
    BUDGET_BUDDY_INSIGHTS_CMD: "claude",
    PATH: "/usr/bin",
    HOME: "/home/user",
  });

  assert.equal("RISEUP_PAT" in env, false);
  assert.equal("RISEUP_API_BASE" in env, false);
  assert.equal("npm_config_userconfig" in env, false);
  assert.equal("BUDGET_BUDDY_CACHE_DIR" in env, false);
  assert.equal("BUDGET_BUDDY_INSIGHTS_CMD" in env, false);
  assert.equal(env.PATH, "/usr/bin");
  assert.equal(env.HOME, "/home/user");
});
