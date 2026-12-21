// Mirrors the server's response shapes (server/src/http/dto.ts, services/queryService.ts).

export type SourceType = "note" | "url";
export type ItemStatus = "pending" | "processing" | "ready" | "failed";

export interface ItemSummary {
  id: string;
  sourceType: SourceType;
  title: string | null;
  url: string | null;
  status: ItemStatus;
  error: string | null;
  chunkCount: number;
  contentPreview: string | null;
  contentLength: number;
  createdAt: string;
  updatedAt: string;
}

export interface ItemList {
  items: ItemSummary[];
  total: number;
  limit: number;
  offset: number;
}

export type IngestInput = { type: "note"; content: string; title?: string } | { type: "url"; url: string; title?: string };

export interface Citation {
  n: number;
  itemId: string;
  title: string;
  sourceType: SourceType;
  url: string | null;
  snippet: string;
  score: number;
  cited: boolean;
}

export interface QueryResult {
  answer: string;
  sources: Citation[];
  model: string | null;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: { field: string; message: string }[]; requestId?: string };
}
