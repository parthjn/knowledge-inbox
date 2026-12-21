import { describe, expect, it } from "vitest";
import { parseCitations } from "../src/services/queryService.js";
import { extractFromHtml } from "../src/services/pageFetcher.js";
import { assertPublicUrl } from "../src/services/urlGuard.js";

describe("extractFromHtml", () => {
  it("prefers the article body, drops chrome and scripts, keeps paragraphs", () => {
    const html = `<html><head><title>My Post</title><script>alert(1)</script></head><body>
      <nav>Home | About</nav>
      <article><h1>Heading</h1><p>First paragraph with enough words to count as content here.</p><p>Second<br>line.</p></article>
      <footer>© 2026</footer></body></html>`;
    const { title, text } = extractFromHtml(html);
    expect(title).toBe("My Post");
    expect(text).toBe("Heading\n\nFirst paragraph with enough words to count as content here.\n\nSecond\nline.");
  });

  it("strips footnote markers so they can't be mistaken for citations", () => {
    const html = `<body><main><p>RAG was introduced in 2020.<sup class="reference">[4]</sup> It is widely used.[12]</p>
      <ol class="references"><li>Some paper title</li></ol></main></body>`;
    expect(extractFromHtml(html).text).toBe("RAG was introduced in 2020. It is widely used.");
  });
});

describe("parseCitations", () => {
  it("finds single, grouped and adjacent citations", () => {
    expect([...parseCitations("A [1]. B [2, 3][5]. Not [x].")]).toEqual([1, 2, 3, 5]);
  });
});

describe("assertPublicUrl", () => {
  it.each(["http://127.0.0.1/", "http://localhost:4000/", "http://169.254.169.254/latest", "http://10.1.2.3/", "http://[::1]/", "http://[::ffff:192.168.0.1]/"])(
    "blocks %s",
    async (url) => {
      await expect(assertPublicUrl(new URL(url))).rejects.toThrow(/private or reserved/);
    },
  );

  it("blocks non-http schemes", async () => {
    await expect(assertPublicUrl(new URL("file:///etc/passwd"))).rejects.toThrow(/scheme/);
  });

  it("allows public IPs", async () => {
    await expect(assertPublicUrl(new URL("http://93.184.215.14/"))).resolves.toBeUndefined();
  });
});
