export type AttemptState = "in_progress" | "submitted" | "expired";

export type AttemptPolicy = {
  used: number;
  max: number;
  openAt?: Date | null;
  closeAt?: Date | null;
  now: Date;
};

/**
 * Attempts are server-authoritative. The deadline is stored when the attempt
 * starts, so closing the tab or changing the clock cannot extend it.
 */
export function deadlineFor(startedAt: Date, timeLimitMin: number, extraMinutes = 0): Date {
  const minutes = Math.max(1, timeLimitMin) + Math.max(0, extraMinutes);
  return new Date(startedAt.getTime() + minutes * 60_000);
}

export function canStartAttempt(policy: AttemptPolicy): { allowed: boolean; reason?: string } {
  if (policy.openAt && policy.now.getTime() < policy.openAt.getTime()) return { allowed: false, reason: "This quiz has not opened yet." };
  if (policy.closeAt && policy.now.getTime() > policy.closeAt.getTime()) return { allowed: false, reason: "This quiz has closed." };
  if (policy.max > 0 && policy.used >= policy.max) return { allowed: false, reason: `No attempts left (limit ${policy.max}).` };
  return { allowed: true };
}

/** 30 seconds of grace covers a slow submit without letting a late start pass. */
export function isExpired(deadline: Date, now: Date, graceSeconds = 30): boolean {
  return now.getTime() > deadline.getTime() + graceSeconds * 1000;
}

export function attemptState(attempt: { submittedAt: Date | null; deadlineAt: Date }, now: Date, graceSeconds = 30): AttemptState {
  if (attempt.submittedAt) return "submitted";
  return isExpired(attempt.deadlineAt, now, graceSeconds) ? "expired" : "in_progress";
}

/**
 * Shuffle with a deterministic seed so the same attempt renders the same order
 * on reload, while two learners get different orders. Mulberry32.
 */
export function seededShuffle<T>(items: T[], seed: number): T[] {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = out[i] as T;
    const b = out[j] as T;
    out[i] = b;
    out[j] = a;
  }
  return out;
}
