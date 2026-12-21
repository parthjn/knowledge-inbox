# Knowledge Inbox

A small web app for saving notes and URLs and asking questions about them. Answers come from a RAG pipeline and cite their sources.

- **Backend:** Node + Express (TypeScript). SQLite through Node's built-in `node:sqlite`, so there are no native modules to compile. OpenAI is used for embeddings and answers.
- **Frontend:** React 19 with hooks, Vite, and plain CSS.

## Running it

Requires **Node 22.13+** (built and tested on Node 26).

```bash
npm install
cp .env.example .env    # optional: add OPENAI_API_KEY
npm run dev             # API on :4000, UI on http://localhost:5173
```

**No API key needed to try it.** Without `OPENAI_API_KEY` the app runs fully offline:

- Embeddings are keyword-hash vectors.
- The "answer" is an extract of the best-matching sentences, with citations.

Set the key to get real semantic search and generated answers. `OPENAI_BASE_URL` points it at any OpenAI-compatible server (Ollama, vLLM, Azure).

```bash
npm test             # 45 backend tests (unit + HTTP, no network needed)
npm run typecheck    # server + web
npm run build && npm start   # compiled API (frontend: npm run build -w web)
```

All settings are optional and listed with their defaults in [.env.example](.env.example).

## API

All errors share one shape, and each response carries an `X-Request-Id` header that matches the logs:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Invalid request body: url: must start with http:// or https://",
             "details": [{ "field": "url", "message": "must start with http:// or https://" }], "requestId": "…" } }
```

| Method & path | Body / params | Success | Errors |
|---|---|---|---|
| `POST /ingest` | `{ "type": "note", "content": "…", "title"?: "…" }` or `{ "type": "url", "url": "https://…", "title"?: "…" }` | **202** `{ item }` with a `Location: /items/:id` header. `item.status` is `pending` | 400 validation, 400 bad JSON, 413 too large, 415 not JSON |
| `GET /items` | `?limit=1..100&offset=` | 200 `{ items, total, limit, offset }`, newest first. Items carry `contentPreview`, not full content | 400 |
| `GET /items/:id` | | 200 `{ item }`, including full `content` | 400 bad id, 404 |
| `DELETE /items/:id` | | 204 | 404 |
| `POST /query` | `{ "question": "…", "topK"?: 1..20 }` | 200 `{ answer, model, sources: [{ n, itemId, title, sourceType, url, snippet, score, cited }] }` | 400, 502 if the LLM or embedding API fails |
| `GET /health` | | 200: AI provider, item counts by status, number of indexed chunks | |

Choices worth pointing out:

- **`/ingest` returns `202`, not `201`.** Fetching, chunking and embedding run in the background, and the item moves `pending → processing → ready | failed`. A failed URL fetch (404 page, timeout, blocked host, a JavaScript-only page) is stored on the item as a readable `error`. It is not an HTTP error, because the request itself was valid.
- **Each source has a `cited` flag.** The server parses `[n]` markers out of the answer, so the UI can show the sources the answer actually used, separately from everything that was retrieved.
- **No relevant chunks means no LLM call.** If no chunk clears `MIN_SIMILARITY`, the API answers "couldn't find anything" directly. That saves a call and removes the main source of made-up answers.

## Architecture

```
server/src
├── index.ts              startup: load vectors, resume unfinished jobs, graceful shutdown
├── container.ts          composition root (wires implementations; tests override parts)
├── config.ts             env parsed + validated by zod, fails fast at startup
├── http/                 Express: app, routes/, zod schemas, DTOs, error + logging middleware
├── services/
│   ├── ingestionService  submit → queue → fetch → chunk → embed → index → ready/failed
│   ├── queryService      embed question → top-k → LLM with numbered sources → parse citations
│   ├── chunker           sentence/paragraph-aware chunking
│   ├── pageFetcher       server-side fetch + readable-text extraction (cheerio)
│   └── urlGuard          SSRF protection
├── repositories/         ItemRepository (SQL), VectorStore (SQLite + in-memory index)
├── ai/                   Embedder / AnswerGenerator interfaces; openai.ts, local.ts, prompt.ts
└── lib/                  errors, job queue, vector math

web/src
├── api/                  typed fetch client + response types, ApiError with field errors
├── hooks/                useItems (list, polls while items are in flight), useAsk (cancels stale queries)
└── components/           IngestForm, ItemList, AskPanel, AnswerView (clickable [n] → source card)
```

Routes only validate input and shape the response. Services hold the logic and depend on interfaces (`Embedder`, `AnswerGenerator`, `PageFetcher`), so tests run the real pipeline with fakes, and replacing OpenAI is a one-file change.

## Design decisions and tradeoffs

### Chunking

**Strategy:** sentences grouped within paragraphs, packed up to `CHUNK_SIZE` = 1000 characters (about 250 tokens). Each chunk starts with up to 150 characters of whole sentences from the end of the previous chunk ([chunker.ts](server/src/services/chunker.ts)).

- **Why sentence boundaries.** Fixed character windows cut sentences in half, which gives worse embeddings and citation snippets that are hard to read. Notes and web pages are mostly prose, so sentence and paragraph breaks are cheap, good split points.
- **Why about 250 tokens.** Small chunks match a question precisely. Large chunks carry more context but blur the embedding. 250 tokens is a common middle ground, and 5 chunks still fit easily in the prompt.
- **Why overlap.** A fact that spans a chunk boundary can still be found from at least one chunk.
- **Title prefix.** Each chunk is embedded as `title + "\n\n" + chunk`, while only the plain chunk is stored. A chunk like "It shipped in 2021." retrieves far better when the embedding knows it is about "Rust 1.56".
- **Not done:** token-exact or semantic (embedding-boundary) chunking, and section-aware Markdown or HTML splitting. They are better for long structured documents but cost more than they return here.
- **Limits:** characters approximate tokens, and the sentence regex is naive about abbreviations ("e.g."). Neither causes failures; at worst a chunk is a little uneven.

### Vector store: SQLite + exact search in memory

SQLite is the source of truth: items, chunks, and embeddings stored as `Float32` BLOBs, normalised to unit length. On startup every vector is loaded into memory, and a query is a brute-force dot product ([vectorStore.ts](server/src/repositories/vectorStore.ts)).

- **Why.** It needs no extra service and is a single file on disk. Search is *exact*, so it has no ANN recall loss and no index tuning. I measured about 15 ms to scan 10k chunks at 1536 dimensions, which is plenty for a personal inbox.
- **Why not sqlite-vec, pgvector, Chroma or Qdrant.** Each adds a native extension or another process to install and run, for a benefit that only appears well past this scale. The `VectorStore` class is the seam where any of them would plug in.
- **Model changes are handled.** Each item records its `embedding_model`. If you switch from offline mode to OpenAI, startup re-embeds existing items from their stored text. Vectors of a different dimension are skipped until that finishes.

### Asynchronous ingestion

`POST /ingest` saves the item as `pending` and puts a job on an in-process queue (concurrency limit, de-duplicated by item id). The UI polls only while some item is still pending or processing.

- **Restart-safe.** The job state lives in SQLite, so on startup any `pending` or `processing` items are queued again.
- **Atomic, idempotent indexing.** Chunks are replaced in one transaction, so a retry never leaves duplicates. Deleting an item mid-pipeline is handled too.

### Answer quality and safety

- **Grounded prompt.** The system prompt allows only the provided sources, requires `[n]` citations, and requires "I couldn't find that" when the answer isn't there. Source text is wrapped in `<source>` tags and declared to be data, which is basic prompt-injection hygiene for content fetched from the web.
- **Low temperature (0.1)**, and the similarity threshold above means the LLM is never called with nothing relevant.
- **SSRF protection.** The server fetches user-supplied URLs, so [urlGuard.ts](server/src/services/urlGuard.ts) rejects anything that resolves to loopback, private, link-local or reserved ranges. That includes cloud metadata at `169.254.169.254` and IPv4-mapped IPv6 addresses. Redirects are followed manually so every hop is checked. The fetch also has a timeout, a 5 MB body cap and a content-type allow-list.
- **Page text extraction.** Scripts, navigation, headers, footers and footnote markers are removed, and `<article>` or `<main>` is preferred over `<body>`. Footnote markers like `[4]` would otherwise be confused with citation markers.

### Debuggability

- **Structured JSON logs (pino).** Every request gets a request id, and ingestion and query events carry `itemId`, timings, chunk counts, top similarity score and the cited sources. In a terminal the logs are pretty-printed.
- **Errors have a stable `code`, a human-readable `message`, and per-field `details`.** The UI shows the field message next to the input.
- **Status codes:** 400 / 404 / 413 / 415 for client problems, 502 when the LLM or embedding API fails, 500 (logged with stack) for anything unexpected. A bad config fails at startup with a readable list of what is wrong.

## What breaks at scale

| Pressure | What breaks | Fix |
|---|---|---|
| Around 100k+ chunks | Brute-force scan grows linearly (about 150 ms per query at 100k) and every vector must fit in RAM | An ANN index (HNSW via sqlite-vec, pgvector or Qdrant). Keep the `VectorStore` interface |
| More than one API instance | The in-memory index and job queue are per process: instances disagree and jobs can run twice | A shared vector DB plus a real queue (BullMQ or SQS) with separate workers |
| Concurrent writes | SQLite allows one writer at a time | Postgres (with pgvector, which covers vectors too) |
| Large or many URLs | Embedding cost and OpenAI rate limits. The SDK retries 429s, but there is no global throttling | Rate-limited workers, batching across items, caching embeddings by content hash |
| Pages that need JavaScript | `fetch` + cheerio only sees server-rendered HTML; such items fail with a clear error | A headless browser fetcher behind the same `PageFetcher` interface |
| Hostile URLs | DNS can change between the SSRF check and the connection (DNS rebinding) | Pin the resolved IP in a custom HTTP agent, or send fetches through an egress proxy |
| Large corpora | Retrieval quality: pure vector search misses exact terms (names, error codes) | Hybrid search (BM25 via SQLite FTS5 + vectors), then a reranker |

## What I'd change for production

- **Auth and multi-tenancy:** a `user_id` on every row, applied as a filter in every query.
- **Infrastructure:** Postgres + pgvector, and a durable queue with retries, backoff and a dead-letter state. Expose a `POST /items/:id/retry` endpoint.
- **Streaming:** stream answers over SSE so the first words appear sooner. Also replace polling with SSE or WebSocket status updates.
- **Evaluation:** a small labelled question set to tune `CHUNK_SIZE`, `TOP_K` and `MIN_SIMILARITY` against retrieval recall and answer faithfulness, instead of the current intuition-based defaults.
- **Observability:** OpenTelemetry traces across ingest and query, token and cost metrics per request, and request rate limiting.
- **Content:** deduplicate by URL or content hash, re-fetch stale URLs, and support PDFs and other file types.

## Deliberately left out

Auth, Docker/Kubernetes, a UI component library, global state libraries (the state is two hooks), and an ORM (the SQL is short and easy to read).
