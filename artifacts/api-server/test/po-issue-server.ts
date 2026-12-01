import express from "express";
import { pool } from "@workspace/db";
import { createApiRouter } from "../src/routes";
import type { StoreAuthResolver } from "../src/middlewares/storeUser";

const resolveTestUser: StoreAuthResolver = (req) => {
  const userId = req.get("x-test-user-id") ?? null;
  return {
    userId,
    sessionClaims: userId
      ? {
          email: `${userId}@example.invalid`,
          name: userId,
        }
      : {},
  };
};

const app = express();
app.use(express.json());
app.use("/api", createApiRouter(resolveTestUser));

const server = app.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (!address || typeof address === "string") {
    console.error("Secondary API server did not bind to a TCP port.");
    process.exit(1);
    return;
  }
  process.stdout.write(`${JSON.stringify({ event: "ready", port: address.port })}\n`);
});

process.on("SIGTERM", () => {
  server.close(() => {
    void pool.end().then(() => process.exit(0));
  });
});
