import { z } from "zod";

/**
 * All runtime configuration comes from environment variables, validated once at
 * startup so a bad value fails fast with a readable message instead of a
 * confusing error deep inside a request.
 */
const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_PATH: z.string().default("./data/inbox.db"),

  // AI provider. "auto" = OpenAI when a key is present, otherwise the offline local provider.
  AI_PROVIDER: z.enum(["auto", "openai", "local"]).default("auto"),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_BASE_URL: z.string().url().optional(),
  EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  CHAT_MODEL: z.string().default("gpt-4.1-mini"),

  // Retrieval / chunking knobs.
  CHUNK_SIZE: z.coerce.number().int().min(200).default(1000),
  CHUNK_OVERLAP: z.coerce.number().int().min(0).default(150),
  TOP_K: z.coerce.number().int().min(1).max(20).default(5),
  MIN_SIMILARITY: z.coerce.number().min(-1).max(1).default(0.2),

  // URL fetching.
  FETCH_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  FETCH_MAX_BYTES: z.coerce.number().int().positive().default(5 * 1024 * 1024),
  ALLOW_PRIVATE_URLS: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  INGEST_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
});

export type Config = z.infer<typeof EnvSchema> & { aiProvider: "openai" | "local" };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const cfg = parsed.data;
  if (cfg.CHUNK_OVERLAP >= cfg.CHUNK_SIZE) {
    throw new Error("CHUNK_OVERLAP must be smaller than CHUNK_SIZE");
  }
  if (cfg.AI_PROVIDER === "openai" && !cfg.OPENAI_API_KEY) {
    throw new Error("AI_PROVIDER=openai requires OPENAI_API_KEY");
  }
  const aiProvider =
    cfg.AI_PROVIDER === "auto" ? (cfg.OPENAI_API_KEY ? "openai" : "local") : cfg.AI_PROVIDER;
  return { ...cfg, aiProvider };
}
