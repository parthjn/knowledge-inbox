import { z } from "zod";

export const MAX_NOTE_CHARS = 100_000;
const MAX_TITLE_CHARS = 200;

const title = z.string().trim().max(MAX_TITLE_CHARS).optional();

const httpUrl = z
  .string()
  .trim()
  .max(2048)
  .url("must be a valid URL")
  .refine((u) => /^https?:\/\//i.test(u), "must start with http:// or https://");

export const IngestRequest = z.discriminatedUnion(
  "type",
  [
    z.object({
      type: z.literal("note"),
      content: z.string().trim().min(1, "must not be empty").max(MAX_NOTE_CHARS),
      title,
    }),
    z.object({ type: z.literal("url"), url: httpUrl, title }),
  ],
  { error: 'type must be "note" or "url"' },
);
export type IngestRequest = z.infer<typeof IngestRequest>;

export const ListItemsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const ItemIdParams = z.object({ id: z.string().uuid("must be a valid item id") });

export const QueryRequest = z.object({
  question: z.string().trim().min(3, "must be at least 3 characters").max(1000),
  topK: z.number().int().min(1).max(20).optional(),
});
