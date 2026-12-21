/** Turns text into vectors. Implementations must return one vector per input, in order. */
export interface Embedder {
  readonly model: string;
  embed(texts: string[]): Promise<number[][]>;
}

/** A retrieved chunk as presented to the answer generator; `n` is its citation number. */
export interface ContextSource {
  n: number;
  title: string;
  text: string;
}

export interface GeneratedAnswer {
  answer: string;
  model: string;
}

/** Produces a grounded answer for a question from numbered context sources. */
export interface AnswerGenerator {
  readonly model: string;
  generate(question: string, sources: ContextSource[]): Promise<GeneratedAnswer>;
}
