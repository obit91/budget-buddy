import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

function listen(server) {
  return new Promise((resolve, reject) => {
    const cleanup = () => server.off("error", reject);

    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      cleanup();
      resolve();
    });
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}

test("startServer rejects with a friendly message when the port is already in use", async () => {
  const occupiedServer = http.createServer((_request, response) => {
    response.end("occupied");
  });

  await listen(occupiedServer);
  const occupiedAddress = occupiedServer.address();
  const occupiedPort = occupiedAddress.port;
  const originalPort = process.env.PORT;

  process.env.PORT = String(occupiedPort);

  try {
    const serverModuleUrl = new URL(
      `../src/server.js?start-server-eaddrinuse=${occupiedPort}`,
      import.meta.url,
    );
    const { startServer } = await import(serverModuleUrl.href);

    await assert.rejects(
      () => startServer(),
      (error) => {
        assert.match(error.message, new RegExp(`Port ${occupiedPort} is already in use`));
        assert.match(error.message, /Another Budget Buddy instance may already be running/);
        assert.match(error.message, /set PORT to a free port/);
        return true;
      },
    );
  } finally {
    if (originalPort === undefined) {
      delete process.env.PORT;
    } else {
      process.env.PORT = originalPort;
    }

    await close(occupiedServer);
  }
});
