// FSRS-4.5 scheduler with the published default weights. The formulas are kept
// in this one pure module so scheduling is testable and the UI never computes
// due dates itself.
export const DEFAULT_WEIGHTS: readonly number[] = [
  0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246,
  1.587, 0.2272, 2.8755,
];

export type Grade = 1 | 2 | 3 | 4; // again | hard | good | easy
export type CardState = {
  stability: number;
  difficulty: number;
  dueAt: Date;
  intervalDays: number;
  reps: number;
  lapses: number;
};
export type ReviewInput = {
  stability: number;
  difficulty: number;
  lastReviewedAt: Date | null;
  now: Date;
  grade: Grade;
  reps: number;
  lapses: number;
};

const DECAY = -0.5;
const FACTOR = 19 / 81;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const w = (i: number) => DEFAULT_WEIGHTS[i] ?? 0;

export function retrievability(elapsedDays: number, stability: number): number {
  if (stability <= 0) return 0;
  return Math.pow(1 + FACTOR * (Math.max(0, elapsedDays) / stability), DECAY);
}

/** Interval (days) that lands at the desired retention; 0.9 by default. */
export function intervalFor(stability: number, desiredRetention = 0.9): number {
  const raw = (stability / FACTOR) * (Math.pow(desiredRetention, 1 / DECAY) - 1);
  return Math.max(1, Math.round(raw));
}

function initDifficulty(grade: Grade): number {
  return clamp(w(4) - Math.exp(w(5) * (grade - 1)) + 1, 1, 10);
}

function nextDifficulty(difficulty: number, grade: Grade): number {
  const delta = difficulty - w(6) * (grade - 3);
  const meanReversion = w(7) * initDifficulty(4) + (1 - w(7)) * delta;
  return clamp(meanReversion, 1, 10);
}

/** One review → the card's next stability, difficulty and due date. */
export function reviewCard(input: ReviewInput): CardState {
  const { grade, now, reps, lapses } = input;
  const last = input.lastReviewedAt ?? now;
  const elapsedDays = Math.max(0, (now.getTime() - last.getTime()) / 86_400_000);
  const isNew = reps === 0;
  const stability = isNew ? Math.max(0.1, w(grade - 1)) : Math.max(0.1, input.stability);
  const difficulty = isNew ? initDifficulty(grade) : input.difficulty;
  const r = isNew ? 0.9 : retrievability(elapsedDays, stability);

  let nextStability: number;
  let nextLapses = lapses;
  if (grade === 1 && !isNew) {
    nextStability = Math.max(
      0.1,
      w(11) * Math.pow(difficulty, -w(12)) * (Math.pow(stability + 1, w(13)) - 1) * Math.exp(w(14) * (1 - r)),
    );
    nextLapses = lapses + 1;
  } else if (isNew) {
    nextStability = stability;
  } else {
    const hardPenalty = grade === 2 ? w(15) : 1;
    const easyBonus = grade === 4 ? w(16) : 1;
    const growth =
      1 +
      Math.exp(w(8)) *
        (11 - difficulty) *
        Math.pow(stability, -w(9)) *
        (Math.exp(w(10) * (1 - r)) - 1) *
        hardPenalty *
        easyBonus;
    nextStability = Math.max(0.1, stability * growth);
  }

  nextStability = Math.min(36_500, nextStability);
  const intervalDays = intervalFor(nextStability);
  return {
    stability: nextStability,
    difficulty: nextDifficulty(difficulty, grade),
    intervalDays,
    dueAt: new Date(now.getTime() + intervalDays * 86_400_000),
    reps: reps + 1,
    lapses: nextLapses,
  };
}

/** Lowest-mastery, then most-overdue card: the explainable "study next" pick. */
export function pickNextReview<T extends { dueAt: Date; mastery?: number }>(cards: T[], now: Date): T | null {
  const due = cards.filter((c) => c.dueAt.getTime() <= now.getTime());
  if (!due.length) return null;
  return [...due].sort((a, b) => (a.mastery ?? 0) - (b.mastery ?? 0) || a.dueAt.getTime() - b.dueAt.getTime())[0] ?? null;
}

/**
 * Mastery moves toward 1 on a correct answer and toward 0 on a wrong one,
 * with a decaying step so a long streak cannot produce 1.0 from two answers.
 * Returns 0..1 plus the human-readable reason shown in the UI.
 */
export function updateMastery(
  previous: number,
  correct: boolean,
  attempts: number,
): { score: number; reason: string } {
  const step = Math.max(0.08, 0.45 / (1 + attempts * 0.15));
  const next = clamp(previous + (correct ? step : -step), 0, 1);
  return {
    score: Math.round(next * 1000) / 1000,
    reason: correct
      ? `Correct — mastery moved up by ${Math.round(step * 100)} points.`
      : `Incorrect — mastery moved down by ${Math.round(step * 100)} points.`,
  };
}
