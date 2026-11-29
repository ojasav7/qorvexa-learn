export type CompletionRule =
  | { kind: "view"; minPercent: number }
  | { kind: "quiz" }
  | { kind: "manual" };

export type CompletionEvidence = {
  watchedPercent?: number;
  quizPassed?: boolean;
  manual?: boolean;
};

/**
 * A lesson is complete when the evidence its rule asks for exists. Rules are
 * per lesson, so a reading lesson can be "opened it", a video "watched 90%",
 * and a quiz "passed" without hard-coding those choices in the UI.
 */
export function isLessonComplete(rule: CompletionRule, evidence: CompletionEvidence): boolean {
  switch (rule.kind) {
    case "view":
      return (evidence.watchedPercent ?? 0) >= rule.minPercent;
    case "quiz":
      return evidence.quizPassed === true;
    case "manual":
      return evidence.manual === true;
  }
}

export type LessonWeight = { id: string; durationMin: number; completed: boolean };

/**
 * Course progress weighted by lesson duration (a 40-minute workshop counts more
 * than a 2-minute intro), rounded, and monotonic: re-watching or reordering can
 * never make a learner's progress go backwards.
 */
export function coursePercent(lessons: LessonWeight[], previousPercent = 0): number {
  const weight = (l: LessonWeight) => Math.max(1, Math.round(l.durationMin));
  const total = lessons.reduce((sum, l) => sum + weight(l), 0);
  const done = lessons.filter((l) => l.completed).reduce((sum, l) => sum + weight(l), 0);
  const computed = total === 0 ? 0 : Math.round((done / total) * 100);
  return Math.max(Math.min(previousPercent, 100), Math.min(100, Math.max(0, computed)));
}

/** The next lesson a learner should open: first incomplete, in order. */
export function nextLesson<T extends { completed: boolean }>(lessons: T[]): T | null {
  return lessons.find((l) => !l.completed) ?? null;
}

/**
 * Drip release: a lesson becomes available N days after enrollment. Null means
 * immediately. Availability is inclusive to the second.
 */
export function isReleased(releaseAfterDays: number | null, enrolledAt: Date, now: Date): boolean {
  if (releaseAfterDays === null || releaseAfterDays <= 0) return true;
  const availableAt = enrolledAt.getTime() + releaseAfterDays * 86_400_000;
  return now.getTime() >= availableAt;
}
