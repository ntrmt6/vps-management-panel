import fs from "node:fs/promises";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { createApp } from "./app";

async function main() {
  await fs.mkdir(env.APPS_ROOT, { recursive: true });
  await fs.mkdir(env.DATA_DIR, { recursive: true });

  const app = createApp();

  const server = app.listen(env.PORT, "127.0.0.1", () => {
    logger.info(`vps-management-panel listening on 127.0.0.1:${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
  logger.error({ err }, "fatal startup error");
  process.exit(1);
});
