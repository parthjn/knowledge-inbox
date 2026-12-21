import { pino } from "pino";
import { loadConfig } from "../src/config.js";
import { buildContainer } from "../src/container.js";
import type { FetchedPage, PageFetcher } from "../src/services/pageFetcher.js";

export const silentLogger = pino({ level: "silent" });

/** A PageFetcher that serves canned pages instead of hitting the network. */
export class FakeFetcher implements PageFetcher {
  constructor(private readonly pages: Record<string, FetchedPage | Error>) {}
  async fetch(url: string): Promise<FetchedPage> {
    const page = this.pages[url];
    if (!page) throw new Error(`no fake page for ${url}`);
    if (page instanceof Error) throw page;
    return page;
  }
}

export function buildTestContainer(fetcher: PageFetcher = new FakeFetcher({})) {
  const config = loadConfig({ DATABASE_PATH: ":memory:", AI_PROVIDER: "local", LOG_LEVEL: "silent" });
  return buildContainer(config, silentLogger, { fetcher });
}
