import { describe, expect, it } from "vitest";
import { coursePercent, isLessonComplete, isReleased, nextLesson } from "../../src/lib/domain/progress";

describe("isLessonComplete", () => {
  it("requires the configured watch percentage", () => {
    expect(isLessonComplete({ kind: "view", minPercent: 90 }, { watchedPercent: 89 })).toBe(false);
    expect(isLessonComplete({ kind: "view", minPercent: 90 }, { watchedPercent: 90 })).toBe(true);
  });

  it("requires a passed quiz for quiz lessons", () => {
    expect(isLessonComplete({ kind: "quiz" }, { watchedPercent: 100 })).toBe(false);
    expect(isLessonComplete({ kind: "quiz" }, { quizPassed: false })).toBe(false);
    expect(isLessonComplete({ kind: "quiz" }, { quizPassed: true })).toBe(true);
  });

  it("requires explicit manual completion", () => {
    expect(isLessonComplete({ kind: "manual" }, {})).toBe(false);
    expect(isLessonComplete({ kind: "manual" }, { manual: true })).toBe(true);
  });
});

describe("coursePercent", () => {
  const lessons = [
    { id: "a", durationMin: 10, completed: true },
    { id: "b", durationMin: 30, completed: false },
  ];

  it("weights by lesson duration", () => {
    expect(coursePercent(lessons)).toBe(25);
  });

  it("never goes backwards when progress was higher", () => {
    expect(coursePercent(lessons, 80)).toBe(80);
  });

  it("handles an empty course and clamps at 100", () => {
    expect(coursePercent([])).toBe(0);
    expect(coursePercent([{ id: "a", durationMin: 1, completed: true }], 100)).toBe(100);
  });
});

describe("nextLesson and release", () => {
  it("returns the first incomplete lesson", () => {
    expect(nextLesson([{ completed: true }, { completed: false }, { completed: false }])).toEqual({ completed: false });
    expect(nextLesson([{ completed: true }])).toBeNull();
  });

  it("releases immediately when no drip delay is set", () => {
    expect(isReleased(null, new Date("2026-01-01"), new Date("2026-01-01"))).toBe(true);
    expect(isReleased(0, new Date("2026-01-01"), new Date("2026-01-01"))).toBe(true);
  });

  it("releases a dripped lesson only after N days", () => {
    const enrolled = new Date("2026-01-01T00:00:00Z");
    expect(isReleased(2, enrolled, new Date("2026-01-02T23:59:59Z"))).toBe(false);
    expect(isReleased(2, enrolled, new Date("2026-01-03T00:00:00Z"))).toBe(true);
  });
});
