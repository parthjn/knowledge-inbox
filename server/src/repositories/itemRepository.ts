import { randomUUID } from "node:crypto";
import type { Database } from "../db/database.js";

export type SourceType = "note" | "url";
export type ItemStatus = "pending" | "processing" | "ready" | "failed";

export interface Item {
  id: string;
  sourceType: SourceType;
  title: string | null;
  url: string | null;
  content: string | null;
  status: ItemStatus;
  error: string | null;
  chunkCount: number;
  embeddingModel: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ItemRow {
  id: string;
  source_type: SourceType;
  title: string | null;
  url: string | null;
  content: string | null;
  status: ItemStatus;
  error: string | null;
  chunk_count: number;
  embedding_model: string | null;
  created_at: string;
  updated_at: string;
}

const toItem = (r: ItemRow): Item => ({
  id: r.id,
  sourceType: r.source_type,
  title: r.title,
  url: r.url,
  content: r.content,
  status: r.status,
  error: r.error,
  chunkCount: r.chunk_count,
  embeddingModel: r.embedding_model,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export interface NewItem {
  sourceType: SourceType;
  title?: string | null;
  url?: string | null;
  content?: string | null;
}

/** Plain data access for items. No business rules live here. */
export class ItemRepository {
  constructor(private readonly db: Database) {}

  create(input: NewItem): Item {
    const now = new Date().toISOString();
    const row: ItemRow = {
      id: randomUUID(),
      source_type: input.sourceType,
      title: input.title ?? null,
      url: input.url ?? null,
      content: input.content ?? null,
      status: "pending",
      error: null,
      chunk_count: 0,
      embedding_model: null,
      created_at: now,
      updated_at: now,
    };
    this.db
      .prepare(
        `INSERT INTO items (id, source_type, title, url, content, status, error, chunk_count, embedding_model, created_at, updated_at)
         VALUES (:id, :source_type, :title, :url, :content, :status, :error, :chunk_count, :embedding_model, :created_at, :updated_at)`,
      )
      .run({ ...row });
    return toItem(row);
  }

  findById(id: string): Item | null {
    const row = this.db.prepare("SELECT * FROM items WHERE id = ?").get(id) as ItemRow | undefined;
    return row ? toItem(row) : null;
  }

  findByIds(ids: string[]): Map<string, Item> {
    if (ids.length === 0) return new Map();
    const placeholders = ids.map(() => "?").join(",");
    const rows = this.db.prepare(`SELECT * FROM items WHERE id IN (${placeholders})`).all(...ids) as unknown as ItemRow[];
    return new Map(rows.map((r) => [r.id, toItem(r)]));
  }

  list(limit: number, offset: number): { items: Item[]; total: number } {
    const rows = this.db
      .prepare("SELECT * FROM items ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?")
      .all(limit, offset) as unknown as ItemRow[];
    const { total } = this.db.prepare("SELECT COUNT(*) AS total FROM items").get() as { total: number };
    return { items: rows.map(toItem), total };
  }

  /** Items that must be (re)processed on startup: unfinished, or embedded with a different model. */
  findNeedingIndexing(embeddingModel: string): Item[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM items
         WHERE status IN ('pending', 'processing')
            OR (status = 'ready' AND (embedding_model IS NULL OR embedding_model != ?))
         ORDER BY created_at ASC`,
      )
      .all(embeddingModel) as unknown as ItemRow[];
    return rows.map(toItem);
  }

  update(
    id: string,
    patch: Partial<Pick<Item, "title" | "content" | "status" | "error" | "chunkCount" | "embeddingModel">>,
  ): void {
    const columns: Record<string, string> = {
      title: "title",
      content: "content",
      status: "status",
      error: "error",
      chunkCount: "chunk_count",
      embeddingModel: "embedding_model",
    };
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return;
    const sets = entries.map(([k]) => `${columns[k]} = :${k}`).join(", ");
    this.db
      .prepare(`UPDATE items SET ${sets}, updated_at = :updatedAt WHERE id = :id`)
      .run({ ...Object.fromEntries(entries), updatedAt: new Date().toISOString(), id } as Record<string, string | number | null>);
  }

  delete(id: string): boolean {
    return this.db.prepare("DELETE FROM items WHERE id = ?").run(id).changes > 0;
  }

  countByStatus(): Record<ItemStatus, number> {
    const rows = this.db.prepare("SELECT status, COUNT(*) AS n FROM items GROUP BY status").all() as {
      status: ItemStatus;
      n: number;
    }[];
    const counts: Record<ItemStatus, number> = { pending: 0, processing: 0, ready: 0, failed: 0 };
    for (const r of rows) counts[r.status] = r.n;
    return counts;
  }
}
