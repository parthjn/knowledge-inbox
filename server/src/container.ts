import { createAIProviders, type AIProviders } from "./ai/index.js";
import type { Config } from "./config.js";
import { openDatabase, type Database } from "./db/database.js";
import { createApp } from "./http/app.js";
import { JobQueue } from "./lib/jobQueue.js";
import { errorMessage } from "./lib/errors.js";
import type { Logger } from "./logger.js";
import { ItemRepository } from "./repositories/itemRepository.js";
import { VectorStore } from "./repositories/vectorStore.js";
import { IngestionService } from "./services/ingestionService.js";
import { HttpPageFetcher, type PageFetcher } from "./services/pageFetcher.js";
import { QueryService } from "./services/queryService.js";

/** Composition root: wires concrete implementations together. Tests pass overrides. */
export function buildContainer(
  config: Config,
  logger: Logger,
  overrides: Partial<AIProviders & { fetcher: PageFetcher; db: Database }> = {},
) {
  const db = overrides.db ?? openDatabase(config.DATABASE_PATH);
  const ai = { ...createAIProviders(config), ...overrides };
  const items = new ItemRepository(db);
  const vectors = new VectorStore(db);
  const queue = new JobQueue(config.INGEST_CONCURRENCY, (key, err) =>
    logger.error({ itemId: key, err: errorMessage(err) }, "ingestion job crashed"),
  );
  const fetcher =
    overrides.fetcher ??
    new HttpPageFetcher({
      timeoutMs: config.FETCH_TIMEOUT_MS,
      maxBytes: config.FETCH_MAX_BYTES,
      allowPrivate: config.ALLOW_PRIVATE_URLS,
    });

  const ingestion = new IngestionService({
    items,
    vectors,
    embedder: ai.embedder,
    fetcher,
    queue,
    chunking: { chunkSize: config.CHUNK_SIZE, overlap: config.CHUNK_OVERLAP },
    logger: logger.child({ component: "ingestion" }),
  });
  const queries = new QueryService({
    items,
    vectors,
    embedder: ai.embedder,
    generator: ai.generator,
    minSimilarity: config.MIN_SIMILARITY,
    logger: logger.child({ component: "query" }),
  });

  const app = createApp({
    logger,
    items,
    vectors,
    ingestion,
    queries,
    topK: config.TOP_K,
    providerInfo: { provider: config.aiProvider, embeddingModel: ai.embedder.model, chatModel: ai.generator.model },
  });

  return { app, db, items, vectors, queue, ingestion, queries };
}
