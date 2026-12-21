import { Router } from "express";
import { NotFoundError } from "../../lib/errors.js";
import type { ItemRepository } from "../../repositories/itemRepository.js";
import type { IngestionService } from "../../services/ingestionService.js";
import { toItemDetail, toItemSummary } from "../dto.js";
import { ItemIdParams, ListItemsQuery } from "../schemas.js";
import { validate } from "../validate.js";

export function itemsRouter(items: ItemRepository, ingestion: IngestionService): Router {
  const router = Router();

  router.get("/", (req, res) => {
    const { limit, offset } = validate(ListItemsQuery, req.query, "query parameters");
    const page = items.list(limit, offset);
    res.json({ items: page.items.map(toItemSummary), total: page.total, limit, offset });
  });

  router.get("/:id", (req, res) => {
    const { id } = validate(ItemIdParams, req.params, "path parameters");
    const item = items.findById(id);
    if (!item) throw new NotFoundError(`Item ${id} not found`);
    res.json({ item: toItemDetail(item) });
  });

  router.delete("/:id", (req, res) => {
    const { id } = validate(ItemIdParams, req.params, "path parameters");
    ingestion.delete(id);
    res.status(204).end();
  });

  return router;
}
