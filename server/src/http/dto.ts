import type { Item } from "../repositories/itemRepository.js";

const PREVIEW_CHARS = 280;

/** Public shape of an item in list responses (content is previewed, not sent in full). */
export function toItemSummary(item: Item) {
  return {
    id: item.id,
    sourceType: item.sourceType,
    title: item.title,
    url: item.url,
    status: item.status,
    error: item.error,
    chunkCount: item.chunkCount,
    contentPreview: item.content ? item.content.slice(0, PREVIEW_CHARS) : null,
    contentLength: item.content?.length ?? 0,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export function toItemDetail(item: Item) {
  return { ...toItemSummary(item), content: item.content };
}
