import type { Embedder } from "../ai/index.js";
import { NotFoundError, errorMessage } from "../lib/errors.js";
import type { JobQueue } from "../lib/jobQueue.js";
import type { Logger } from "../logger.js";
import type { Item, ItemRepository } from "../repositories/itemRepository.js";
import type { VectorStore } from "../repositories/vectorStore.js";
import { chunkText, normalizeText, type ChunkOptions } from "./chunker.js";
import type { PageFetcher } from "./pageFetcher.js";

/** Upper bound on indexed text per item, to keep embedding cost bounded for huge pages. */
const MAX_INDEXED_CHARS = 200_000;
const MAX_TITLE_CHARS = 120;

export interface IngestionDeps {
  items: ItemRepository;
  vectors: VectorStore;
  embedder: Embedder;
  fetcher: PageFetcher;
  queue: JobQueue;
  chunking: ChunkOptions;
  logger: Logger;
}

/**
 * Ingestion is asynchronous: the API stores the item as `pending` and returns
 * immediately; a background job fetches (for URLs), chunks, embeds and indexes it,
 * then marks it `ready` or `failed` with a human-readable error.
 */
export class IngestionService {
  constructor(private readonly deps: IngestionDeps) {}

  submitNote(input: { content: string; title?: string }): Item {
    const content = normalizeText(input.content);
    const item = this.deps.items.create({
      sourceType: "note",
      title: input.title?.trim() || deriveTitle(content),
      content,
    });
    this.schedule(item.id);
    return item;
  }

  submitUrl(input: { url: string; title?: string }): Item {
    const item = this.deps.items.create({ sourceType: "url", url: input.url, title: input.title?.trim() || null });
    this.schedule(item.id);
    return item;
  }

  delete(id: string): void {
    if (!this.deps.items.delete(id)) throw new NotFoundError(`Item ${id} not found`);
    this.deps.vectors.removeItem(id);
  }

  /** Re-enqueues unfinished items and items embedded with another model (e.g. after switching providers). */
  resumeUnfinished(): number {
    const items = this.deps.items.findNeedingIndexing(this.deps.embedder.model);
    for (const item of items) this.schedule(item.id);
    return items.length;
  }

  private schedule(itemId: string): void {
    this.deps.queue.enqueue(itemId, () => this.process(itemId));
  }

  /** The pipeline for one item. Never throws: failures are recorded on the item. */
  async process(itemId: string): Promise<void> {
    const { items, vectors, embedder, fetcher, chunking } = this.deps;
    const log = this.deps.logger.child({ itemId });
    const item = items.findById(itemId);
    if (!item) return; // deleted while queued

    const started = Date.now();
    items.update(itemId, { status: "processing", error: null });
    try {
      let { content, title } = item;
      if (item.sourceType === "url" && !content) {
        const page = await fetcher.fetch(item.url!);
        content = page.text;
        title = title || page.title || new URL(page.finalUrl).hostname;
        items.update(itemId, { content, title });
        log.info({ url: item.url, finalUrl: page.finalUrl, chars: content.length }, "fetched url");
      }

      const chunks = chunkText((content ?? "").slice(0, MAX_INDEXED_CHARS), chunking);
      if (chunks.length === 0) throw new Error("Item has no text to index");

      // Prefix each chunk with its document title before embedding: short chunks like
      // "It was released in 2021." retrieve far better with that context attached.
      const embeddings = await embedder.embed(chunks.map((c) => (title ? `${title}\n\n${c.text}` : c.text)));

      if (!items.findById(itemId)) return; // deleted while we were embedding
      vectors.replaceItemChunks(
        itemId,
        chunks.map((c, i) => ({ ...c, embedding: embeddings[i]! })),
      );
      items.update(itemId, { status: "ready", chunkCount: chunks.length, embeddingModel: embedder.model });
      log.info({ chunks: chunks.length, durationMs: Date.now() - started, model: embedder.model }, "item indexed");
    } catch (err) {
      items.update(itemId, { status: "failed", error: errorMessage(err) });
      log.warn({ err: errorMessage(err), durationMs: Date.now() - started }, "item ingestion failed");
    }
  }
}

function deriveTitle(content: string): string {
  const firstLine = content.split("\n", 1)[0]!.trim();
  return firstLine.length > MAX_TITLE_CHARS ? `${firstLine.slice(0, MAX_TITLE_CHARS - 1)}…` : firstLine;
}
