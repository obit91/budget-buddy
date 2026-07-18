process.env.BUDGET_BUDDY_LIVE_RELOAD = "1";

const { startServer } = await import("../src/server.js");

await startServer();
