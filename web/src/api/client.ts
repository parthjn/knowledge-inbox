import type { ApiErrorBody, IngestInput, ItemList, ItemSummary, QueryResult } from "./types";

const BASE = "/api";

/** An error response from the API, with the server's machine-readable code. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      ...init,
      headers: init.body ? { "content-type": "application/json", ...init.headers } : init.headers,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(0, "NETWORK_ERROR", "Can't reach the server. Is the API running?");
  }
  if (res.status === 204) return undefined as T;

  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const e = (body as ApiErrorBody | null)?.error;
    const fieldErrors = Object.fromEntries((e?.details ?? []).map((d) => [d.field, d.message]));
    throw new ApiError(res.status, e?.code ?? "HTTP_ERROR", e?.message ?? `Request failed (HTTP ${res.status})`, fieldErrors);
  }
  return body as T;
}

export const api = {
  listItems: (limit = 100) => request<ItemList>(`/items?limit=${limit}`),
  ingest: (input: IngestInput) =>
    request<{ item: ItemSummary }>("/ingest", { method: "POST", body: JSON.stringify(input) }).then((r) => r.item),
  deleteItem: (id: string) => request<void>(`/items/${id}`, { method: "DELETE" }),
  query: (question: string, signal?: AbortSignal) =>
    request<QueryResult>("/query", { method: "POST", body: JSON.stringify({ question }), signal }),
};
