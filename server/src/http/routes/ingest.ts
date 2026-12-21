import { Router } from "express";
import type { IngestionService } from "../../services/ingestionService.js";
import { toItemSummary } from "../dto.js";
import { IngestRequest } from "../schemas.js";
import { validate } from "../validate.js";

export function ingestRouter(ingestion: IngestionService): Router {
  const router = Router();

  // 202 Accepted: the item is stored and queued; poll GET /items/:id for status.
  router.post("/", (req, res) => {
    const body = validate(IngestRequest, req.body);
    const item = body.type === "note" ? ingestion.submitNote(body) : ingestion.submitUrl(body);
    req.log.info({ itemId: item.id, sourceType: item.sourceType }, "item accepted for ingestion");
    res.status(202).location(`/items/${item.id}`).json({ item: toItemSummary(item) });
  });

  return router;
}
