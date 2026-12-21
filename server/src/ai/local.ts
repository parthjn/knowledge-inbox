import { createHash } from "node:crypto";
import type { AnswerGenerator, ContextSource, Embedder, GeneratedAnswer } from "./types.js";

/**
 * Offline fallbacks so the app runs (and tests pass) with no API key.
 * They are deliberately simple and are NOT semantic: they match on shared words.
 */

const STOPWORDS = new Set(
  "a an and are as at be but by can did do does for from has have how i if in is it its me my of on or our so that the their them then there these they this to was we were what when where which who why will with you your".split(
    " ",
  ),
);

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((t) => !STOPWORDS.has(t))
    .map((t) => (t.length > 4 && t.endsWith("s") ? t.slice(0, -1) : t)); // crude plural folding
}

/** Feature-hashed bag of unigrams + bigrams with log term frequency. */
export class LocalHashEmbedder implements Embedder {
  readonly model = "local-hash-v1";
  constructor(private readonly dimensions = 512) {}

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.embedOne(t));
  }

  private embedOne(text: string): number[] {
    const vec = new Array<number>(this.dimensions).fill(0);
    const tokens = tokenize(text);
    const features = [...tokens, ...tokens.slice(1).map((t, i) => `${tokens[i]}_${t}`)];
    const counts = new Map<string, number>();
    for (const f of features) counts.set(f, (counts.get(f) ?? 0) + 1);
    for (const [feature, count] of counts) {
      const h = createHash("md5").update(feature).digest();
      const bucket = h.readUInt32LE(0) % this.dimensions;
      const sign = (h[4]! & 1) === 0 ? 1 : -1;
      vec[bucket]! += sign * (1 + Math.log(count));
    }
    return vec;
  }
}

/** Extractive "answer": the sentence from each source that best overlaps the question. */
export class ExtractiveAnswerGenerator implements AnswerGenerator {
  readonly model = "local-extractive";

  async generate(question: string, sources: ContextSource[]): Promise<GeneratedAnswer> {
    const q = new Set(tokenize(question));
    const picks = sources
      .map((s) => ({ n: s.n, ...bestSentence(s.text, q) }))
      .filter((p) => p.overlap > 0)
      .slice(0, 3);

    const answer = picks.length
      ? `Most relevant passages from your saved content (offline mode, no LLM configured):\n\n${picks
          .map((p) => `- ${p.sentence} [${p.n}]`)
          .join("\n")}`
      : "I couldn't find that in your saved content.";
    return { answer, model: this.model };
  }
}

function bestSentence(text: string, query: Set<string>): { sentence: string; overlap: number } {
  let best = { sentence: "", overlap: 0 };
  for (const sentence of text.split(/(?<=[.!?])\s+|\n+/)) {
    const overlap = new Set(tokenize(sentence).filter((t) => query.has(t))).size;
    if (overlap > best.overlap) best = { sentence: sentence.trim(), overlap };
  }
  return best;
}
