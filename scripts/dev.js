process.env.BUDGET_BUDDY_LIVE_RELOAD = "1";

const { startServer } = await import("../src/server.js");

try {
  await startServer();
} catch (error) {
  console.error(`Budget Buddy could not start: ${error.message}`);
  process.exitCode = 1;
}
