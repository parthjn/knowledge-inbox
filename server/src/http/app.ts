import express, { type Express } from "express";
import type { Logger } from "../logger.js";
import type { ItemRepository } from "../repositories/itemRepository.js";
import type { VectorStore } from "../repositories/vectorStore.js";
import type { IngestionService } from "../services/ingestionService.js";
import type { QueryService } from "../services/queryService.js";
import { errorHandler, notFoundHandler, requestLogger, requireJson } from "./middleware.js";
import { ingestRouter } from "./routes/ingest.js";
import { itemsRouter } from "./routes/items.js";
import { queryRouter } from "./routes/query.js";

export interface AppDeps {
  logger: Logger;
  items: ItemRepository;
  vectors: VectorStore;
  ingestion: IngestionService;
  queries: QueryService;
  topK: number;
  providerInfo: { provider: string; embeddingModel: string; chatModel: string };
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(requestLogger(deps.logger));
  app.use(requireJson);
  app.use(express.json({ limit: "512kb" }));

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      ai: deps.providerInfo,
      items: deps.items.countByStatus(),
      indexedChunks: deps.vectors.size,
    });
  });
  app.use("/ingest", ingestRouter(deps.ingestion));
  app.use("/items", itemsRouter(deps.items, deps.ingestion));
  app.use("/query", queryRouter(deps.queries, deps.topK));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
