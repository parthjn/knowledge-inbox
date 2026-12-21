import type { AnswerGenerator, ContextSource, Embedder } from "../ai/index.js";
import type { Logger } from "../logger.js";
import type { ItemRepository, SourceType } from "../repositories/itemRepository.js";
import type { VectorStore } from "../repositories/vectorStore.js";

export interface Citation {
  /** The number used in the answer text, e.g. [2]. */
  n: number;
  itemId: string;
  title: string;
  sourceType: SourceType;
  url: string | null;
  snippet: string;
  score: number;
  /** Whether the answer actually references this source. */
  cited: boolean;
}

export interface QueryResult {
  answer: string;
  sources: Citation[];
  model: string | null;
}

export interface QueryDeps {
  items: ItemRepository;
  vectors: VectorStore;
  embedder: Embedder;
  generator: AnswerGenerator;
  minSimilarity: number;
  logger: Logger;
}

export class QueryService {
  constructor(private readonly deps: QueryDeps) {}

  async ask(question: string, topK: number): Promise<QueryResult> {
    const { items, vectors, embedder, generator, minSimilarity, logger } = this.deps;
    const started = Date.now();

    if (vectors.size === 0) {
      return { answer: "Your inbox has no indexed content yet. Add a note or URL first.", sources: [], model: null };
    }

    const [queryEmbedding] = await embedder.embed([question]);
    const hits = vectors.search(queryEmbedding!, topK, minSimilarity);
    const retrievalMs = Date.now() - started;

    // No relevant context: answer directly instead of letting the LLM guess.
    if (hits.length === 0) {
      logger.info({ retrievalMs, hits: 0 }, "query answered without llm (no relevant chunks)");
      return { answer: "I couldn't find anything relevant to that in your saved content.", sources: [], model: null };
    }

    const itemsById = items.findByIds([...new Set(hits.map((h) => h.itemId))]);
    const context: (ContextSource & { hit: (typeof hits)[number] })[] = hits.map((hit, i) => ({
      n: i + 1,
      title: itemsById.get(hit.itemId)?.title ?? "Untitled",
      text: hit.text,
      hit,
    }));

    const { answer, model } = await generator.generate(question, context);
    const citedNumbers = parseCitations(answer);

    logger.info(
      {
        retrievalMs,
        totalMs: Date.now() - started,
        hits: hits.length,
        topScore: Number(hits[0]!.score.toFixed(3)),
        cited: [...citedNumbers],
        model,
      },
      "query answered",
    );

    return {
      answer,
      model,
      sources: context.map(({ n, title, hit }) => {
        const item = itemsById.get(hit.itemId);
        return {
          n,
          itemId: hit.itemId,
          title,
          sourceType: item?.sourceType ?? "note",
          url: item?.url ?? null,
          snippet: hit.text,
          score: Number(hit.score.toFixed(4)),
          cited: citedNumbers.has(n),
        };
      }),
    };
  }
}

/** Extracts citation numbers like [1], [2, 3] or [1][4] from an answer. */
export function parseCitations(answer: string): Set<number> {
  const found = new Set<number>();
  for (const group of answer.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)) {
    for (const n of group[1]!.split(",")) found.add(Number(n.trim()));
  }
  return found;
}
