import type OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";
import { OpenAIAnswerGenerator, OpenAIEmbedder } from "../src/ai/openai.js";
import { UpstreamError } from "../src/lib/errors.js";

describe("OpenAIEmbedder", () => {
  it("batches requests and orders vectors by the returned index", async () => {
    const create = vi.fn(async ({ input }: { input: string[] }) => ({
      // Return the batch in reverse order to prove we sort by `index`.
      data: input.map((text, index) => ({ index, embedding: [text.length] })).reverse(),
    }));
    const embedder = new OpenAIEmbedder({ embeddings: { create } } as unknown as OpenAI, "m");
    const texts = Array.from({ length: 100 }, (_, i) => "x".repeat(i + 1));

    const vectors = await embedder.embed(texts);
    expect(create).toHaveBeenCalledTimes(2); // 96 + 4
    expect(vectors.map((v) => v[0])).toEqual(texts.map((t) => t.length));
  });

  it("wraps API failures as 502 UpstreamError", async () => {
    const create = vi.fn().mockRejectedValue(new Error("rate limited"));
    const embedder = new OpenAIEmbedder({ embeddings: { create } } as unknown as OpenAI, "m");
    await expect(embedder.embed(["a"])).rejects.toMatchObject({ status: 502, message: expect.stringContaining("rate limited") });
  });
});

describe("OpenAIAnswerGenerator", () => {
  it("sends system rules + numbered sources and returns the completion", async () => {
    const create = vi.fn().mockResolvedValue({ model: "gpt-x", choices: [{ message: { content: " It is blue [1]. " } }] });
    const gen = new OpenAIAnswerGenerator({ chat: { completions: { create } } } as unknown as OpenAI, "gpt-x");

    const result = await gen.generate("What colour?", [{ n: 1, title: "Sky", text: "The sky is blue." }]);
    expect(result).toEqual({ answer: "It is blue [1].", model: "gpt-x" });
    const { messages } = create.mock.calls[0]![0];
    expect(messages[0].content).toMatch(/ONLY/);
    expect(messages[1].content).toContain('<source id="1" title="Sky">\nThe sky is blue.\n</source>');
  });

  it("treats an empty completion as an upstream error", async () => {
    const create = vi.fn().mockResolvedValue({ choices: [{ message: { content: "" } }] });
    const gen = new OpenAIAnswerGenerator({ chat: { completions: { create } } } as unknown as OpenAI, "m");
    await expect(gen.generate("q", [])).rejects.toBeInstanceOf(UpstreamError);
  });
});
