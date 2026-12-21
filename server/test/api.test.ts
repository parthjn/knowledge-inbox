import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { FetchError } from "../src/lib/errors.js";
import { FakeFetcher, buildTestContainer } from "./helpers.js";

const fetcher = new FakeFetcher({
  "https://example.com/rust": {
    finalUrl: "https://example.com/rust",
    title: "Rust ownership",
    text: "Rust uses an ownership model to manage memory. Each value has a single owner. When the owner goes out of scope the value is dropped.",
  },
  "https://example.com/broken": new FetchError("Server responded with HTTP 404"),
});

let c: ReturnType<typeof buildTestContainer>;
beforeEach(() => {
  c = buildTestContainer(fetcher);
});

async function ingest(body: object) {
  const res = await request(c.app).post("/ingest").send(body);
  await c.queue.onIdle();
  return res;
}

describe("POST /ingest", () => {
  it("accepts a note with 202, then indexes it in the background", async () => {
    const res = await ingest({ type: "note", content: "The office wifi password is hunter2.\nAsk Priya if it changes." });
    expect(res.status).toBe(202);
    expect(res.headers.location).toBe(`/items/${res.body.item.id}`);
    expect(res.body.item).toMatchObject({ sourceType: "note", status: "pending", title: "The office wifi password is hunter2." });

    const item = (await request(c.app).get(`/items/${res.body.item.id}`)).body.item;
    expect(item).toMatchObject({ status: "ready", chunkCount: 1, error: null });
    expect(item.content).toContain("hunter2");
  });

  it("fetches a URL server-side and uses the page title", async () => {
    const res = await ingest({ type: "url", url: "https://example.com/rust" });
    const item = (await request(c.app).get(`/items/${res.body.item.id}`)).body.item;
    expect(item).toMatchObject({ status: "ready", title: "Rust ownership", url: "https://example.com/rust" });
  });

  it("records fetch failures on the item instead of failing the request", async () => {
    const res = await ingest({ type: "url", url: "https://example.com/broken" });
    expect(res.status).toBe(202);
    const item = (await request(c.app).get(`/items/${res.body.item.id}`)).body.item;
    expect(item).toMatchObject({ status: "failed", error: "Server responded with HTTP 404" });
  });

  it.each([
    [{ type: "note", content: "   " }, "content"],
    [{ type: "url", url: "ftp://example.com" }, "url"],
    [{ type: "url", url: "not a url" }, "url"],
    [{ type: "video", url: "https://x.com" }, "type"],
    [{}, "type"],
  ])("rejects invalid body %j with 400", async (body, field) => {
    const res = await request(c.app).post("/ingest").send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toContain(field);
    expect(res.body.error.requestId).toBeTruthy();
  });

  it("rejects malformed JSON with 400 and non-JSON with 415", async () => {
    const bad = await request(c.app).post("/ingest").set("content-type", "application/json").send("{oops");
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("INVALID_JSON");
    const text = await request(c.app).post("/ingest").set("content-type", "text/plain").send("hi");
    expect(text.status).toBe(415);
  });
});

describe("GET /items", () => {
  it("lists newest first with pagination metadata", async () => {
    await ingest({ type: "note", content: "first note" });
    await ingest({ type: "note", content: "second note" });
    const res = await request(c.app).get("/items?limit=1");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 2, limit: 1, offset: 0 });
    expect(res.body.items[0].title).toBe("second note");
    expect(res.body.items[0]).not.toHaveProperty("content");
  });

  it("validates query params and ids", async () => {
    expect((await request(c.app).get("/items?limit=1000")).status).toBe(400);
    expect((await request(c.app).get("/items/not-a-uuid")).status).toBe(400);
    expect((await request(c.app).get("/items/00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("deletes an item and removes it from search", async () => {
    const { body } = await ingest({ type: "note", content: "Bananas are yellow." });
    expect((await request(c.app).delete(`/items/${body.item.id}`)).status).toBe(204);
    expect(c.vectors.size).toBe(0);
    expect((await request(c.app).delete(`/items/${body.item.id}`)).status).toBe(404);
  });
});

describe("POST /query", () => {
  it("answers from saved content with cited sources", async () => {
    await ingest({ type: "url", url: "https://example.com/rust" });
    await ingest({ type: "note", content: "Grocery list: oat milk, eggs, spinach." });

    const res = await request(c.app).post("/query").send({ question: "How does Rust manage memory ownership?" });
    expect(res.status).toBe(200);
    expect(res.body.answer).toContain("[1]");
    expect(res.body.sources[0]).toMatchObject({ n: 1, title: "Rust ownership", sourceType: "url", cited: true });
    expect(res.body.sources[0].snippet).toContain("ownership model");
  });

  it("does not call the LLM when nothing relevant is found", async () => {
    await ingest({ type: "note", content: "Grocery list: oat milk, eggs, spinach." });
    const res = await request(c.app).post("/query").send({ question: "What is the capital of Peru?" });
    expect(res.body).toMatchObject({ sources: [], model: null });
    expect(res.body.answer).toMatch(/couldn't find/);
  });

  it("explains when the inbox is empty", async () => {
    const res = await request(c.app).post("/query").send({ question: "anything?" });
    expect(res.status).toBe(200);
    expect(res.body.answer).toMatch(/no indexed content/);
  });

  it("validates the question", async () => {
    const res = await request(c.app).post("/query").send({ question: "", topK: 99 });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d: { field: string }) => d.field).sort()).toEqual(["question", "topK"]);
  });
});

describe("misc", () => {
  it("returns a JSON 404 for unknown routes and a health report", async () => {
    expect((await request(c.app).get("/nope")).body.error.code).toBe("ROUTE_NOT_FOUND");
    const health = await request(c.app).get("/health");
    expect(health.body).toMatchObject({ status: "ok", ai: { provider: "local" } });
  });
});
