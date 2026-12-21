import { Router } from "express";
import type { QueryService } from "../../services/queryService.js";
import { QueryRequest } from "../schemas.js";
import { validate } from "../validate.js";

export function queryRouter(queries: QueryService, defaultTopK: number): Router {
  const router = Router();

  router.post("/", async (req, res) => {
    const { question, topK } = validate(QueryRequest, req.body);
    res.json(await queries.ask(question, topK ?? defaultTopK));
  });

  return router;
}
