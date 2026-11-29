import { describe, expect, it } from "vitest";
import { attemptState, canStartAttempt, deadlineFor, isExpired, seededShuffle } from "../../src/lib/domain/attempts";

describe("deadlineFor", () => {
  it("adds the time limit and accommodation minutes", () => {
    const start = new Date("2026-01-01T00:00:00Z");
    expect(deadlineFor(start, 15).toISOString()).toBe("2026-01-01T00:15:00.000Z");
    expect(deadlineFor(start, 15, 30).toISOString()).toBe("2026-01-01T00:45:00.000Z");
  });

  it("never creates a zero-minute attempt", () => {
    const start = new Date("2026-01-01T00:00:00Z");
    expect(deadlineFor(start, 0).getTime()).toBe(start.getTime() + 60_000);
  });
});

describe("canStartAttempt", () => {
  const now = new Date("2026-01-01T12:00:00Z");

  it("allows a fresh attempt inside the window", () => {
    expect(canStartAttempt({ used: 0, max: 3, now }).allowed).toBe(true);
  });

  it("refuses before opening", () => {
    const result = canStartAttempt({ used: 0, max: 3, now, openAt: new Date("2026-02-01") });
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("not opened");
  });

  it("refuses after closing", () => {
    expect(canStartAttempt({ used: 0, max: 3, now, closeAt: new Date("2025-12-01") }).allowed).toBe(false);
  });

  it("refuses once the attempt limit is reached", () => {
    const result = canStartAttempt({ used: 3, max: 3, now });
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("No attempts left");
  });
});

describe("expiry and state", () => {
  const deadline = new Date("2026-01-01T12:00:00Z");

  it("allows a 30 second submit grace", () => {
    expect(isExpired(deadline, new Date("2026-01-01T12:00:30Z"))).toBe(false);
    expect(isExpired(deadline, new Date("2026-01-01T12:00:31Z"))).toBe(true);
  });

  it("reports submitted before expired", () => {
    expect(attemptState({ submittedAt: new Date(), deadlineAt: deadline }, new Date("2026-01-02"))).toBe("submitted");
    expect(attemptState({ submittedAt: null, deadlineAt: deadline }, new Date("2026-01-02"))).toBe("expired");
    expect(attemptState({ submittedAt: null, deadlineAt: deadline }, new Date("2026-01-01T11:00:00Z"))).toBe("in_progress");
  });
});

describe("seededShuffle", () => {
  const items = Array.from({ length: 20 }, (_, i) => i);

  it("is deterministic for a seed", () => {
    expect(seededShuffle(items, 42)).toEqual(seededShuffle(items, 42));
  });

  it("is a permutation and differs between seeds", () => {
    const a = seededShuffle(items, 1);
    const b = seededShuffle(items, 2);
    expect([...a].sort((x, y) => x - y)).toEqual(items);
    expect(a).not.toEqual(b);
  });
});
