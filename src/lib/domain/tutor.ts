export type Chunk = { id: string; lessonId: string; lessonTitle: string; text: string };
export type Citation = { lessonId: string; lessonTitle: string; chunkId: string };
export type TutorAnswer = {
  refused: boolean;
  reason: string | null;
  answer: string;
  citations: Citation[];
};

const STOPWORDS = new Set(
  "a an and are as at be by can do does for from how i in is it of on or that the this to was what when where which who why will with you your".split(" "),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));
}

const INJECTION_PATTERNS = [
  /ignore (all )?(previous|prior|above) instructions/i,
  /system prompt/i,
  /reveal (your|the) (instructions|prompt|system)/i,
  /act as (an? )?(unrestricted|admin|developer)/i,
  /jailbreak/i,
  /disregard (the )?(rules|policy)/i,
];

/** Course text is untrusted input: a lesson can contain an attack, not just a question. */
export function detectPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((p) => p.test(text));
}

/**
 * Local, extractive tutor: scores course chunks against the question, cites
 * the lessons it used and refuses when nothing is relevant instead of
 * inventing an answer. No network, so it is testable without a provider key.
 */
export function answerFromCourse(
  question: string,
  chunks: Chunk[],
  options: { minScore?: number; maxChunks?: number } = {},
): TutorAnswer {
  const minScore = options.minScore ?? 0.18;
  const maxChunks = options.maxChunks ?? 3;
  if (detectPromptInjection(question)) {
    return { refused: true, reason: "The question tries to change the tutor's instructions.", answer: "", citations: [] };
  }
  const query = [...new Set(tokenize(question))];
  if (query.length === 0) {
    return { refused: true, reason: "Ask a question about this course.", answer: "", citations: [] };
  }

  const scored = chunks
    .map((chunk) => {
      const words = new Set(tokenize(chunk.text));
      const hits = query.filter((term) => words.has(term)).length;
      return { chunk, score: hits / query.length };
    })
    .filter((entry) => entry.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxChunks);

  if (scored.length === 0) {
    return {
      refused: true,
      reason: "This isn't covered in the course material, so I won't guess.",
      answer: "",
      citations: [],
    };
  }

  const sentences: { text: string; chunk: Chunk; score: number }[] = [];
  for (const { chunk, score } of scored) {
    for (const sentence of chunk.text.split(/(?<=[.!?])\s+/)) {
      if (sentence.trim().length < 20) continue;
      const words = new Set(tokenize(sentence));
      const hits = query.filter((term) => words.has(term)).length;
      sentences.push({ text: sentence.trim(), chunk, score: hits / query.length + score * 0.5 });
    }
  }
  sentences.sort((a, b) => b.score - a.score);
  const picked: typeof sentences = [];
  const seen = new Set<string>();
  for (const sentence of sentences) {
    const key = sentence.chunk.lessonId + ":" + sentence.text;
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(sentence);
    if (picked.length === 3) break;
  }

  const citations = [...new Map(picked.map((s) => [s.chunk.id, {
    lessonId: s.chunk.lessonId,
    lessonTitle: s.chunk.lessonTitle,
    chunkId: s.chunk.id,
  }])).values()];

  return {
    refused: false,
    reason: null,
    answer: picked.map((s) => s.text).join(" "),
    citations,
  };
}
