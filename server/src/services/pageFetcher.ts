import * as cheerio from "cheerio";
import { FetchError, errorMessage } from "../lib/errors.js";
import { normalizeText } from "./chunker.js";
import { assertPublicUrl } from "./urlGuard.js";

export interface FetchedPage {
  finalUrl: string;
  title: string | null;
  text: string;
}

export interface PageFetcherOptions {
  timeoutMs: number;
  maxBytes: number;
  allowPrivate: boolean;
}

export interface PageFetcher {
  fetch(url: string): Promise<FetchedPage>;
}

const MAX_REDIRECTS = 5;
const MIN_TEXT_LENGTH = 50;
const SUPPORTED_TYPES = ["text/html", "application/xhtml+xml", "text/plain", "text/markdown"];

/** Fetches a public web page server-side and extracts its readable text. */
export class HttpPageFetcher implements PageFetcher {
  constructor(private readonly opts: PageFetcherOptions) {}

  async fetch(rawUrl: string): Promise<FetchedPage> {
    const { response, finalUrl } = await this.fetchFollowingRedirects(new URL(rawUrl));
    if (!response.ok) throw new FetchError(`Server responded with HTTP ${response.status}`);

    const contentType = response.headers.get("content-type") ?? "text/html";
    const mime = contentType.split(";")[0]!.trim().toLowerCase();
    if (!SUPPORTED_TYPES.includes(mime)) {
      throw new FetchError(`Unsupported content type "${mime}" (only HTML and plain text pages are supported)`);
    }

    const body = await this.readBody(response, charsetOf(contentType));
    const page = mime === "text/plain" || mime === "text/markdown" ? { title: null, text: normalizeText(body) } : extractFromHtml(body);
    if (page.text.length < MIN_TEXT_LENGTH) {
      throw new FetchError("No readable text found on the page (it may require JavaScript to render)");
    }
    return { finalUrl, ...page };
  }

  /** Follows redirects manually so every hop goes through the SSRF check. */
  private async fetchFollowingRedirects(url: URL): Promise<{ response: Response; finalUrl: string }> {
    const signal = AbortSignal.timeout(this.opts.timeoutMs);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!this.opts.allowPrivate) await assertPublicUrl(url);
      let response: Response;
      try {
        response = await fetch(url, {
          redirect: "manual",
          signal,
          headers: { "user-agent": "KnowledgeInbox/1.0 (+content ingestion)", accept: "text/html,text/plain;q=0.9,*/*;q=0.1" },
        });
      } catch (err) {
        const reason = signal.aborted ? `timed out after ${this.opts.timeoutMs}ms` : errorMessage(err);
        throw new FetchError(`Could not fetch URL: ${reason}`);
      }
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        url = new URL(location, url);
        continue;
      }
      return { response, finalUrl: url.toString() };
    }
    throw new FetchError(`Too many redirects (more than ${MAX_REDIRECTS})`);
  }

  private async readBody(response: Response, charset: string): Promise<string> {
    const declared = Number(response.headers.get("content-length"));
    if (declared > this.opts.maxBytes) throw new FetchError(`Page is too large (${declared} bytes)`);
    if (!response.body) return "";

    const parts: Uint8Array[] = [];
    let received = 0;
    for await (const part of response.body) {
      received += part.byteLength;
      if (received > this.opts.maxBytes) throw new FetchError(`Page is larger than ${this.opts.maxBytes} bytes`);
      parts.push(part);
    }
    let decoder: TextDecoder;
    try {
      decoder = new TextDecoder(charset);
    } catch {
      decoder = new TextDecoder("utf-8");
    }
    return decoder.decode(Buffer.concat(parts));
  }
}

function charsetOf(contentType: string): string {
  return contentType.match(/charset=["']?([\w-]+)/i)?.[1] ?? "utf-8";
}

const NOISE = [
  "script, style, noscript, template, svg, canvas, iframe, form",
  "nav, header, footer, aside, [aria-hidden=true], [role=navigation]",
  // Footnote markers and reference lists (e.g. Wikipedia): noise for retrieval, and "[4]"
  // in the text would be confused with the answer's own [n] citation markers.
  "sup.reference, .references, .reflist, .navbox, .mw-editsection, .printfooter, #catlinks",
].join(", ");
const BLOCKS = "p, div, section, article, li, ul, ol, h1, h2, h3, h4, h5, h6, blockquote, pre, tr, table, dd, dt";

/** Pulls the main readable text out of an HTML document, keeping paragraph breaks. */
export function extractFromHtml(html: string): { title: string | null; text: string } {
  const $ = cheerio.load(html);
  const title =
    $('meta[property="og:title"]').attr("content")?.trim() ||
    $("title").first().text().trim() ||
    $("h1").first().text().trim() ||
    null;

  $(NOISE).remove();
  const mainSelector = ["article", "main", '[role="main"]'].find(
    (sel) => $(sel).first().text().trim().length >= MIN_TEXT_LENGTH,
  );
  const root = $(mainSelector ?? "body").first();

  root.find("br").replaceWith("\n");
  root.find(BLOCKS).each((_, el) => {
    $(el).prepend("\n\n").append("\n\n");
  });
  const text = root.text().replace(/\[(?:\d+|[a-z]|citation needed|edit)\]/gi, "");
  return { title, text: normalizeText(text) };
}
