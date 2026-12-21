import type { Config } from "../config.js";
import { ExtractiveAnswerGenerator, LocalHashEmbedder } from "./local.js";
import { OpenAIAnswerGenerator, OpenAIEmbedder, createOpenAIClient } from "./openai.js";
import type { AnswerGenerator, Embedder } from "./types.js";

export type { AnswerGenerator, ContextSource, Embedder, GeneratedAnswer } from "./types.js";

export interface AIProviders {
  embedder: Embedder;
  generator: AnswerGenerator;
}

export function createAIProviders(config: Config): AIProviders {
  if (config.aiProvider === "openai") {
    const client = createOpenAIClient({ apiKey: config.OPENAI_API_KEY!, baseURL: config.OPENAI_BASE_URL });
    return {
      embedder: new OpenAIEmbedder(client, config.EMBEDDING_MODEL),
      generator: new OpenAIAnswerGenerator(client, config.CHAT_MODEL),
    };
  }
  return { embedder: new LocalHashEmbedder(), generator: new ExtractiveAnswerGenerator() };
}
