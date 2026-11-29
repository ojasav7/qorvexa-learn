export type QuestionKind =
  | "single"
  | "multi"
  | "truefalse"
  | "short"
  | "numeric"
  | "essay"
  | "file"
  | "match";

export type GradableQuestion = {
  id: string;
  type: QuestionKind;
  points: number;
  correct: string[];
  tolerance?: number | null;
};

export type AnswerValue = string | string[] | number | null;
export type AnswerMap = Record<string, AnswerValue>;

export type QuestionResult = {
  id: string;
  earned: number;
  max: number;
  correct: boolean;
  needsManual: boolean;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function asArray(answer: AnswerValue): string[] {
  if (Array.isArray(answer)) return answer.map(String);
  if (answer === null || answer === undefined) return [];
  return [String(answer)];
}

/**
 * Grades one answer. Partial credit for multi-select is
 * (hits − wrong picks) / correct picks, clamped to 0..1. Wrong picks only
 * subtract when negative marking is enabled; essays and file uploads are
 * always sent to a human.
 */
export function gradeQuestion(
  question: GradableQuestion,
  answer: AnswerValue,
  options: { negativeMarking?: boolean } = {},
): QuestionResult {
  const max = Math.max(0, question.points);
  const base = { id: question.id, max, needsManual: false };
  const correct = question.correct;

  switch (question.type) {
    case "single":
    case "truefalse":
    case "short": {
      const given = question.type === "short" ? normalizeText(asArray(answer)[0] ?? "") : (asArray(answer)[0] ?? "");
      const expected = correct.map((c) => (question.type === "short" ? normalizeText(c) : c));
      const hit = expected.some((c) => c === given);
      return { ...base, earned: hit ? max : 0, correct: hit };
    }
    case "numeric": {
      const given = typeof answer === "number" ? answer : Number(asArray(answer)[0]);
      const target = Number(correct[0]);
      const tolerance = Math.abs(question.tolerance ?? 0);
      const hit = Number.isFinite(given) && Number.isFinite(target) && Math.abs(given - target) <= tolerance;
      return { ...base, earned: hit ? max : 0, correct: hit };
    }
    case "match": {
      const hit = JSON.stringify(asArray(answer)) === JSON.stringify(correct);
      return { ...base, earned: hit ? max : 0, correct: hit };
    }
    case "multi": {
      const selected = new Set(asArray(answer));
      const expected = new Set(correct);
      if (expected.size === 0) return { ...base, earned: 0, correct: false };
      let hits = 0;
      let misses = 0;
      for (const value of selected) {
        if (expected.has(value)) hits++;
        else misses++;
      }
      const fraction = Math.max(0, Math.min(1, (hits - (options.negativeMarking ? misses : 0)) / expected.size));
      const earned = round2(max * fraction);
      return { ...base, earned, correct: fraction === 1 };
    }
    case "essay":
    case "file":
      return { ...base, earned: 0, correct: false, needsManual: true };
  }
}

export type AttemptGrade = {
  score: number;
  maxScore: number;
  percent: number;
  passed: boolean;
  needsManual: boolean;
  perQuestion: QuestionResult[];
};

/** Grades a whole attempt; `passPercent` decides the pass flag. */
export function gradeAttempt(
  questions: GradableQuestion[],
  answers: AnswerMap,
  options: { passPercent: number; negativeMarking?: boolean },
): AttemptGrade {
  const perQuestion = questions.map((q) => gradeQuestion(q, answers[q.id] ?? null, options));
  const score = round2(perQuestion.reduce((sum, r) => sum + r.earned, 0));
  const maxScore = round2(perQuestion.reduce((sum, r) => sum + r.max, 0));
  const percent = maxScore === 0 ? 0 : round2((score / maxScore) * 100);
  return {
    score,
    maxScore,
    percent,
    passed: percent >= options.passPercent,
    needsManual: perQuestion.some((r) => r.needsManual),
    perQuestion,
  };
}

export type GradeCategory = { name: string; weight: number; earned: number; max: number };

/** Weighted gradebook. Weights must total 100 (validation, not assumption). */
export function weightedGrade(categories: GradeCategory[]): { percent: number; missingWeights: boolean } {
  const totalWeight = Math.round(categories.reduce((s, c) => s + c.weight, 0) * 100) / 100;
  if (Math.abs(totalWeight - 100) > 0.01) return { percent: 0, missingWeights: true };
  let percent = 0;
  for (const c of categories) {
    if (c.max <= 0) continue;
    percent += (c.earned / c.max) * c.weight;
  }
  return { percent: Math.round(percent * 100) / 100, missingWeights: false };
}

/**
 * Late penalty in percent of the assignment's max, capped. Due date is
 * inclusive; a century of lateness still only costs `capPercent`.
 */
export function applyLatePenalty(
  earned: number,
  max: number,
  dueAt: Date,
  submittedAt: Date,
  perDayPercent = 10,
  capPercent = 50,
): number {
  if (submittedAt.getTime() <= dueAt.getTime()) return round2(earned);
  const daysLate = Math.ceil((submittedAt.getTime() - dueAt.getTime()) / 86_400_000);
  const penaltyPercent = Math.min(capPercent, daysLate * perDayPercent);
  return round2(Math.max(0, earned - (max * penaltyPercent) / 100));
}
