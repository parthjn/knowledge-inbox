import OpenAI from "openai";
import { UpstreamError, errorMessage } from "../lib/errors.js";
import { SYSTEM_PROMPT, buildUserPrompt } from "./prompt.js";
import type { AnswerGenerator, ContextSource, Embedder, GeneratedAnswer } from "./types.js";

export interface OpenAIOptions {
  apiKey: string;
  baseURL?: string;
}

/** One shared client: the SDK handles retries (429/5xx, exponential backoff) and timeouts. */
export function createOpenAIClient({ apiKey, baseURL }: OpenAIOptions): OpenAI {
  return new OpenAI({ apiKey, baseURL, maxRetries: 3, timeout: 30_000 });
}

const EMBEDDING_BATCH_SIZE = 96;

export class OpenAIEmbedder implements Embedder {
  constructor(
    private readonly client: OpenAI,
    readonly model: string,
  ) {}

  async embed(texts: string[]): Promise<number[][]> {
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBEDDING_BATCH_SIZE) {
      const batch = texts.slice(i, i + EMBEDDING_BATCH_SIZE);
      try {
        const res = await this.client.embeddings.create({ model: this.model, input: batch });
        // The API returns items with an explicit index; don't rely on ordering.
        const ordered = [...res.data].sort((a, b) => a.index - b.index);
        vectors.push(...ordered.map((d) => d.embedding));
      } catch (err) {
        throw new UpstreamError(`Embedding request failed: ${errorMessage(err)}`);
      }
    }
    return vectors;
  }
}

export class OpenAIAnswerGenerator implements AnswerGenerator {
  constructor(
    private readonly client: OpenAI,
    readonly model: string,
  ) {}

  async generate(question: string, sources: ContextSource[]): Promise<GeneratedAnswer> {
    try {
      const res = await this.client.chat.completions.create({
        model: this.model,
        temperature: 0.1,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: buildUserPrompt(question, sources) },
        ],
      });
      const answer = res.choices[0]?.message?.content?.trim();
      if (!answer) throw new Error("empty completion");
      return { answer, model: res.model ?? this.model };
    } catch (err) {
      throw new UpstreamError(`Answer generation failed: ${errorMessage(err)}`);
    }
  }
}
