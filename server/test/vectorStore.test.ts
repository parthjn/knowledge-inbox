import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/database.js";
import { ItemRepository } from "../src/repositories/itemRepository.js";
import { VectorStore } from "../src/repositories/vectorStore.js";

function setup() {
  const db = openDatabase(":memory:");
  const items = new ItemRepository(db);
  const vectors = new VectorStore(db);
  const a = items.create({ sourceType: "note", content: "a" });
  const b = items.create({ sourceType: "note", content: "b" });
  const chunk = (index: number, embedding: number[]) => ({ index, text: `t${index}`, startOffset: 0, endOffset: 1, embedding });
  vectors.replaceItemChunks(a.id, [chunk(0, [1, 0, 0]), chunk(1, [0, 1, 0])]);
  vectors.replaceItemChunks(b.id, [chunk(0, [0.9, 0.1, 0])]);
  return { db, items, vectors, a, b };
}

describe("VectorStore", () => {
  it("ranks by cosine similarity and returns chunk text", () => {
    const { vectors, a, b } = setup();
    const hits = vectors.search([1, 0, 0], 2, -1);
    expect(hits.map((h) => [h.itemId, h.chunkIndex])).toEqual([
      [a.id, 0],
      [b.id, 0],
    ]);
    expect(hits[0]!.score).toBeCloseTo(1);
    expect(hits[0]!.text).toBe("t0");
  });

  it("filters out hits below the similarity threshold", () => {
    const { vectors } = setup();
    expect(vectors.search([0, 0, 1], 5, 0.1)).toEqual([]);
  });

  it("replaces an item's chunks instead of duplicating them", () => {
    const { vectors, a } = setup();
    vectors.replaceItemChunks(a.id, [{ index: 0, text: "new", startOffset: 0, endOffset: 3, embedding: [0, 0, 1] }]);
    expect(vectors.size).toBe(2);
    expect(vectors.search([0, 0, 1], 1, 0)[0]!.text).toBe("new");
  });

  it("persists vectors and reloads them into a fresh index", () => {
    const { db, vectors } = setup();
    const reloaded = new VectorStore(db);
    expect(reloaded.load()).toBe(vectors.size);
    expect(reloaded.search([0, 1, 0], 1, 0)[0]!.text).toBe("t1");
  });

  it("removes an item from the index", () => {
    const { vectors, items, a } = setup();
    items.delete(a.id);
    vectors.removeItem(a.id);
    expect(vectors.size).toBe(1);
    expect(new VectorStore(vectors["db"]).load()).toBe(1); // cascade removed DB rows too
  });
});
