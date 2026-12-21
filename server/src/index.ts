import { loadConfig } from "./config.js";
import { buildContainer } from "./container.js";
import { createLogger } from "./logger.js";

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
const { app, db, vectors, queue, ingestion } = buildContainer(config, logger);

const loaded = vectors.load();
const resumed = ingestion.resumeUnfinished();

const server = app.listen(config.PORT, () => {
  logger.info(
    { port: config.PORT, aiProvider: config.aiProvider, indexedChunks: loaded, resumedJobs: resumed },
    `API listening on http://localhost:${config.PORT}`,
  );
  if (config.aiProvider === "local") {
    logger.warn("OPENAI_API_KEY not set: using offline keyword embeddings and extractive answers");
  }
});

async function shutdown(signal: string) {
  logger.info({ signal }, "shutting down");
  server.close();
  // Give in-flight ingestion jobs a moment; anything unfinished stays `pending`/`processing`
  // in SQLite and is resumed on next start.
  await Promise.race([queue.onIdle(), new Promise((r) => setTimeout(r, 5_000))]);
  db.close();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
