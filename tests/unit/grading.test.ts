import { describe, expect, it } from "vitest";
import {
  applyLatePenalty,
  gradeAttempt,
  gradeQuestion,
  weightedGrade,
  type GradableQuestion,
} from "../../src/lib/domain/grading";

const q = (over: Partial<GradableQuestion>): GradableQuestion => ({
  id: "q1",
  type: "single",
  points: 10,
  correct: ["a"],
  ...over,
});

describe("gradeQuestion", () => {
  it("grades single choice exactly", () => {
    expect(gradeQuestion(q({}), "a").earned).toBe(10);
    expect(gradeQuestion(q({}), "b").earned).toBe(0);
  });

  it("grades true/false", () => {
    expect(gradeQuestion(q({ type: "truefalse", correct: ["true"] }), "true").correct).toBe(true);
    expect(gradeQuestion(q({ type: "truefalse", correct: ["true"] }), "false").correct).toBe(false);
  });

  it("gives partial credit for multi-select", () => {
    const multi = q({ type: "multi", points: 10, correct: ["a", "b", "c", "d"] });
    expect(gradeQuestion(multi, ["a", "b"]).earned).toBe(5);
    expect(gradeQuestion(multi, ["a", "b", "c", "d"]).earned).toBe(10);
  });

  it("only subtracts wrong picks with negative marking", () => {
    const multi = q({ type: "multi", points: 10, correct: ["a", "b"] });
    expect(gradeQuestion(multi, ["a", "x"]).earned).toBe(5);
    expect(gradeQuestion(multi, ["a", "x"], { negativeMarking: true }).earned).toBe(0);
  });

  it("normalizes short answers", () => {
    const short = q({ type: "short", correct: ["Supply  Chain"] });
    expect(gradeQuestion(short, " supply chain ").correct).toBe(true);
  });

  it("honours numeric tolerance", () => {
    const numeric = q({ type: "numeric", correct: ["3.14"], tolerance: 0.01, points: 5 });
    expect(gradeQuestion(numeric, 3.145).earned).toBe(5);
    expect(gradeQuestion(numeric, 3.2).earned).toBe(0);
  });

  it("sends essays and files to a human", () => {
    const essay = gradeQuestion(q({ type: "essay" }), "long answer");
    expect(essay.needsManual).toBe(true);
    expect(essay.earned).toBe(0);
    expect(gradeQuestion(q({ type: "file" }), "https://x/y.pdf").needsManual).toBe(true);
  });

  it("grades ordered matching", () => {
    const match = q({ type: "match", correct: ["a", "b"], points: 4 });
    expect(gradeQuestion(match, ["a", "b"]).earned).toBe(4);
    expect(gradeQuestion(match, ["b", "a"]).earned).toBe(0);
  });
});

describe("gradeAttempt", () => {
  const questions = [
    q({ id: "q1", points: 10 }),
    q({ id: "q2", type: "single", points: 10, correct: ["b"] }),
  ];

  it("computes score, percent and pass flag", () => {
    const result = gradeAttempt(questions, { q1: "a", q2: "b" }, { passPercent: 70 });
    expect(result.score).toBe(20);
    expect(result.percent).toBe(100);
    expect(result.passed).toBe(true);
  });

  it("fails below the threshold and surfaces manual questions", () => {
    const withEssay = [...questions, q({ id: "q3", type: "essay", points: 10 })];
    const result = gradeAttempt(withEssay, { q1: "a" }, { passPercent: 70 });
    expect(result.passed).toBe(false);
    expect(result.needsManual).toBe(true);
    expect(result.perQuestion.find((r) => r.id === "q3")?.needsManual).toBe(true);
  });
});

describe("weightedGrade", () => {
  it("computes a weighted percent", () => {
    const result = weightedGrade([
      { name: "quizzes", weight: 40, earned: 80, max: 100 },
      { name: "assignments", weight: 60, earned: 90, max: 100 },
    ]);
    expect(result.missingWeights).toBe(false);
    expect(result.percent).toBe(86);
  });

  it("rejects weights that do not total 100", () => {
    expect(weightedGrade([{ name: "a", weight: 40, earned: 1, max: 1 }]).missingWeights).toBe(true);
  });
});

describe("applyLatePenalty", () => {
  const due = new Date("2026-01-10T12:00:00Z");

  it("does not penalize on-time work", () => {
    expect(applyLatePenalty(80, 100, due, due)).toBe(80);
  });

  it("charges per day late and caps the penalty", () => {
    // 2026-01-12T13:00 is 2 days 1 hour late → charged as 3 days (30%).
    expect(applyLatePenalty(80, 100, due, new Date("2026-01-12T13:00:00Z"))).toBe(50);
    expect(applyLatePenalty(80, 100, due, new Date("2027-01-01T00:00:00Z"))).toBe(30);
  });
});
