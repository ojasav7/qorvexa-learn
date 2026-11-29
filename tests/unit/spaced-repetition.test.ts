import { describe, expect, it } from "vitest";
import {
  intervalFor,
  pickNextReview,
  retrievability,
  reviewCard,
  updateMastery,
  type Grade,
} from "../../src/lib/domain/spaced-repetition";

const now = new Date("2026-01-01T00:00:00Z");

describe("FSRS scheduling", () => {
  it("has 90% retrievability at the stability interval", () => {
    expect(retrievability(10, 10)).toBeCloseTo(0.9, 3);
    expect(retrievability(0, 10)).toBe(1);
    expect(retrievability(20, 10)).toBeLessThan(0.9);
  });

  it("schedules longer intervals for better grades on a new card", () => {
    const grade = (g: Grade) => reviewCard({ stability: 0, difficulty: 0, lastReviewedAt: null, now, grade: g, reps: 0, lapses: 0 });
    const again = grade(1).intervalDays;
    const hard = grade(2).intervalDays;
    const good = grade(3).intervalDays;
    const easy = grade(4).intervalDays;
    expect(hard).toBeGreaterThanOrEqual(again);
    expect(good).toBeGreaterThan(hard);
    expect(easy).toBeGreaterThan(good);
  });

  it("grows the interval after a successful review", () => {
    const first = reviewCard({ stability: 0, difficulty: 0, lastReviewedAt: null, now, grade: 3, reps: 0, lapses: 0 });
    const second = reviewCard({
      stability: first.stability,
      difficulty: first.difficulty,
      lastReviewedAt: now,
      now: first.dueAt,
      grade: 3,
      reps: first.reps,
      lapses: first.lapses,
    });
    expect(second.intervalDays).toBeGreaterThan(first.intervalDays);
    expect(second.dueAt.getTime()).toBeGreaterThan(first.dueAt.getTime());
  });

  it("counts a lapse and shortens the interval after 'again'", () => {
    const first = reviewCard({ stability: 0, difficulty: 0, lastReviewedAt: null, now, grade: 4, reps: 0, lapses: 0 });
    const lapsed = reviewCard({
      stability: first.stability,
      difficulty: first.difficulty,
      lastReviewedAt: now,
      now: first.dueAt,
      grade: 1,
      reps: first.reps,
      lapses: first.lapses,
    });
    expect(lapsed.lapses).toBe(1);
    expect(lapsed.intervalDays).toBeLessThan(first.intervalDays);
    expect(intervalFor(lapsed.stability)).toBe(lapsed.intervalDays);
  });
});

describe("mastery", () => {
  it("moves up for correct and down for incorrect, bounded to 0..1", () => {
    expect(updateMastery(0.5, true, 0).score).toBeGreaterThan(0.5);
    expect(updateMastery(0.5, false, 0).score).toBeLessThan(0.5);
    expect(updateMastery(1, true, 0).score).toBe(1);
    expect(updateMastery(0, false, 0).score).toBe(0);
  });

  it("explains the move in plain language", () => {
    expect(updateMastery(0.5, true, 3).reason).toContain("mastery moved up");
  });

  it("picks the lowest-mastery overdue card", () => {
    const due = [
      { id: "a", dueAt: new Date("2025-12-01"), mastery: 0.8 },
      { id: "b", dueAt: new Date("2025-12-20"), mastery: 0.2 },
      { id: "c", dueAt: new Date("2027-01-01"), mastery: 0 },
    ];
    expect(pickNextReview(due, now)?.id).toBe("b");
    expect(pickNextReview([], now)).toBeNull();
  });
});
