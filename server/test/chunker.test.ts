import { describe, expect, it } from "vitest";
import { chunkText, normalizeText } from "../src/services/chunker.js";

const opts = { chunkSize: 200, overlap: 60 };

describe("normalizeText", () => {
  it("collapses whitespace but keeps paragraph breaks", () => {
    expect(normalizeText("  a \t b\r\n\r\n\n\n c  ")).toBe("a b\n\nc");
  });
});

describe("chunkText", () => {
  it("returns no chunks for empty text", () => {
    expect(chunkText("", opts)).toEqual([]);
  });

  it("keeps short text as a single chunk", () => {
    const chunks = chunkText("One sentence. Two sentences.", opts);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.text).toBe("One sentence. Two sentences.");
  });

  it("respects the size limit and never cuts a sentence in half", () => {
    const sentences = Array.from({ length: 30 }, (_, i) => `This is sentence number ${i} of the test.`);
    const chunks = chunkText(sentences.join(" "), opts);
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) {
      expect(c.text.length).toBeLessThanOrEqual(opts.chunkSize);
      expect(c.text).toMatch(/^This is sentence number \d+/);
      expect(c.text).toMatch(/of the test\.$/);
    }
  });

  it("overlaps consecutive chunks by whole sentences", () => {
    const sentences = Array.from({ length: 30 }, (_, i) => `Sentence ${i} is here.`);
    const chunks = chunkText(sentences.join(" "), opts);
    for (let i = 1; i < chunks.length; i++) {
      // The next chunk starts with a whole sentence that also ends the previous chunk's tail.
      const firstOfNext = chunks[i]!.text.split(/(?<=\.)\s/)[0]!;
      expect(chunks[i - 1]!.text.split(/(?<=\.)\s/)).toContain(firstOfNext);
      expect(chunks[i]!.startOffset).toBeLessThan(chunks[i - 1]!.endOffset);
    }
  });

  it("covers the whole text and offsets match the source", () => {
    const text = Array.from({ length: 12 }, (_, i) => `Paragraph ${i}. It has two sentences.`).join("\n\n");
    const chunks = chunkText(text, opts);
    for (const c of chunks) expect(text.slice(c.startOffset, c.endOffset).trim()).toBe(c.text);
    expect(chunks[0]!.startOffset).toBe(0);
    expect(chunks.at(-1)!.endOffset).toBe(text.length);
  });

  it("hard-splits a single sentence longer than the chunk size", () => {
    const longSentence = Array.from({ length: 100 }, () => "word").join(" ");
    const chunks = chunkText(longSentence, opts);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(opts.chunkSize);
    expect(chunks.map((c) => c.text).join(" ")).toContain("word word");
  });

  it("rejects overlap >= chunk size", () => {
    expect(() => chunkText("x", { chunkSize: 100, overlap: 100 })).toThrow();
  });
});
