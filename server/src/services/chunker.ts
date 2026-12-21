/**
 * Structure-aware chunking.
 *
 * 1. Split text into "units": sentences, never crossing a paragraph boundary.
 *    Units longer than the chunk size are split again at word boundaries.
 * 2. Greedily pack units into chunks up to `chunkSize` characters.
 * 3. Start each new chunk with the trailing whole sentences of the previous
 *    one (up to `overlap` chars), so a fact that straddles a boundary is still
 *    retrievable from at least one chunk.
 *
 * Why this approach: notes are short and web pages are prose, so sentence/paragraph
 * boundaries are cheap and good semantic seams. Fixed-size character windows
 * cut sentences in half (worse embeddings, ugly citations); token-exact or
 * semantic (embedding-similarity) chunking costs more for little gain at this scale.
 * Sizes are in characters (≈4 chars/token), so 1000 chars ≈ 250 tokens: small
 * enough to be specific, large enough to carry context.
 */

export interface Chunk {
  index: number;
  text: string;
  /** Offsets into the normalised text, useful for highlighting a citation. */
  startOffset: number;
  endOffset: number;
}

export interface ChunkOptions {
  chunkSize: number;
  overlap: number;
}

interface Span {
  start: number;
  end: number;
}

/** Collapses whitespace noise (common in scraped HTML) while keeping paragraph breaks. */
export function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function chunkText(text: string, { chunkSize, overlap }: ChunkOptions): Chunk[] {
  if (overlap >= chunkSize) throw new Error("overlap must be smaller than chunkSize");
  const units = splitIntoUnits(text, chunkSize);
  if (units.length === 0) return [];

  const len = (spans: Span[]) => (spans.length ? spans[spans.length - 1]!.end - spans[0]!.start : 0);
  const chunks: Chunk[] = [];
  let current: Span[] = [];

  const emit = () => {
    const start = current[0]!.start;
    const end = current[current.length - 1]!.end;
    chunks.push({ index: chunks.length, text: text.slice(start, end).trim(), startOffset: start, endOffset: end });
  };

  for (const unit of units) {
    const candidateLength = current.length ? unit.end - current[0]!.start : unit.end - unit.start;
    if (current.length && candidateLength > chunkSize) {
      emit();
      current = trailingOverlap(current, overlap, chunkSize - (unit.end - unit.start));
    }
    current.push(unit);
  }
  if (current.length) emit();
  return chunks;

  // Take whole units from the end of the previous chunk, within the overlap budget
  // (and never so many that the next unit would push the chunk over the size limit).
  function trailingOverlap(prev: Span[], budget: number, room: number): Span[] {
    const limit = Math.min(budget, room);
    const kept: Span[] = [];
    for (let i = prev.length - 1; i > 0; i--) {
      const next = [prev[i]!, ...kept];
      if (len(next) > limit) break;
      kept.unshift(prev[i]!);
    }
    return kept;
  }
}

/** Sentence spans within paragraphs; oversized sentences are hard-split on word boundaries. */
function splitIntoUnits(text: string, maxLen: number): Span[] {
  const units: Span[] = [];
  const sentenceRe = /[^.!?\n]+(?:[.!?]+["')\]]*)?|[.!?]+/g;
  const paragraphRe = /[^\n]+(?:\n(?!\n)[^\n]+)*/g; // a paragraph = lines separated by single newlines

  for (const para of text.matchAll(paragraphRe)) {
    const paraStart = para.index;
    for (const sentence of para[0].matchAll(sentenceRe)) {
      const raw = sentence[0];
      const lead = raw.length - raw.trimStart().length;
      const start = paraStart + sentence.index + lead;
      const end = paraStart + sentence.index + raw.trimEnd().length;
      if (end <= start) continue;
      if (end - start <= maxLen) units.push({ start, end });
      else units.push(...hardSplit(text, start, end, maxLen));
    }
  }
  return units;
}

function hardSplit(text: string, start: number, end: number, maxLen: number): Span[] {
  const spans: Span[] = [];
  let pos = start;
  while (pos < end) {
    let cut = Math.min(pos + maxLen, end);
    if (cut < end) {
      const space = text.lastIndexOf(" ", cut);
      if (space > pos + maxLen / 2) cut = space; // prefer a word boundary if one is reasonably close
    }
    spans.push({ start: pos, end: cut });
    pos = cut;
    while (pos < end && text[pos] === " ") pos++;
  }
  return spans;
}
