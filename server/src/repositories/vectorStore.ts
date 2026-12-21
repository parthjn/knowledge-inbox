import { transaction, type Database } from "../db/database.js";
import { dot, fromBlob, normalize, toBlob } from "../lib/vectorMath.js";

export interface ChunkToStore {
  index: number;
  text: string;
  startOffset: number;
  endOffset: number;
  embedding: number[];
}

export interface ChunkHit {
  chunkId: number;
  itemId: string;
  chunkIndex: number;
  text: string;
  score: number;
}

interface IndexedChunk {
  chunkId: number;
  itemId: string;
  chunkIndex: number;
  vector: Float32Array;
}

/**
 * SQLite is the source of truth for chunks + embeddings; an in-memory array of
 * unit vectors is the search index, rebuilt from SQLite on startup.
 *
 * Search is exact brute-force cosine similarity: O(N·d) per query. Measured
 * ~15 ms for 10k chunks at d=1536, which is plenty for a single-user inbox
 * and avoids an ANN dependency. See README "What breaks at scale".
 */
export class VectorStore {
  private index: IndexedChunk[] = [];

  constructor(private readonly db: Database) {}

  /** Loads every stored vector into memory. Call once at startup. */
  load(): number {
    const rows = this.db.prepare("SELECT id, item_id, chunk_index, embedding FROM chunks").all() as {
      id: number;
      item_id: string;
      chunk_index: number;
      embedding: Uint8Array;
    }[];
    this.index = rows.map((r) => ({
      chunkId: r.id,
      itemId: r.item_id,
      chunkIndex: r.chunk_index,
      vector: fromBlob(r.embedding),
    }));
    return this.index.length;
  }

  get size(): number {
    return this.index.length;
  }

  /** Atomically replaces all chunks of an item (idempotent, safe for re-indexing). */
  replaceItemChunks(itemId: string, chunks: ChunkToStore[]): void {
    const inserted: IndexedChunk[] = [];
    transaction(this.db, () => {
      this.db.prepare("DELETE FROM chunks WHERE item_id = ?").run(itemId);
      const insert = this.db.prepare(
        `INSERT INTO chunks (item_id, chunk_index, text, start_offset, end_offset, embedding)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      for (const c of chunks) {
        const vector = normalize(c.embedding);
        const { lastInsertRowid } = insert.run(itemId, c.index, c.text, c.startOffset, c.endOffset, toBlob(vector));
        inserted.push({ chunkId: Number(lastInsertRowid), itemId, chunkIndex: c.index, vector });
      }
    });
    // Only touch memory once the DB commit succeeded.
    this.index = this.index.filter((c) => c.itemId !== itemId).concat(inserted);
  }

  /** Drops an item from the in-memory index (DB rows go via ON DELETE CASCADE). */
  removeItem(itemId: string): void {
    this.index = this.index.filter((c) => c.itemId !== itemId);
  }

  search(queryEmbedding: number[], topK: number, minScore: number): ChunkHit[] {
    const q = normalize(queryEmbedding);
    const scored: { chunk: IndexedChunk; score: number }[] = [];
    for (const chunk of this.index) {
      if (chunk.vector.length !== q.length) continue; // embedded by a different model; being re-indexed
      const score = dot(q, chunk.vector);
      if (score >= minScore) scored.push({ chunk, score });
    }
    scored.sort((a, b) => b.score - a.score);
    const top = scored.slice(0, topK);
    if (top.length === 0) return [];

    const texts = this.fetchTexts(top.map((s) => s.chunk.chunkId));
    return top.map(({ chunk, score }) => ({
      chunkId: chunk.chunkId,
      itemId: chunk.itemId,
      chunkIndex: chunk.chunkIndex,
      text: texts.get(chunk.chunkId) ?? "",
      score,
    }));
  }

  private fetchTexts(chunkIds: number[]): Map<number, string> {
    const placeholders = chunkIds.map(() => "?").join(",");
    const rows = this.db.prepare(`SELECT id, text FROM chunks WHERE id IN (${placeholders})`).all(...chunkIds) as {
      id: number;
      text: string;
    }[];
    return new Map(rows.map((r) => [r.id, r.text]));
  }
}
