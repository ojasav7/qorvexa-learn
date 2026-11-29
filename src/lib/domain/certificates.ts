export type EligibilityInput = {
  courseCompleted: boolean;
  requiredScore?: number | null;
  bestScore?: number | null;
};

/** A certificate needs completion, plus the score threshold when one is set. */
export function certificateEligible(input: EligibilityInput): boolean {
  if (!input.courseCompleted) return false;
  if (input.requiredScore === null || input.requiredScore === undefined) return true;
  return (input.bestScore ?? 0) >= input.requiredScore;
}

/** Month arithmetic that clamps instead of rolling over (Jan 31 + 1 month → Feb 28/29). */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export function expiryFrom(issuedAt: Date, validityMonths: number | null | undefined): Date | null {
  if (!validityMonths || validityMonths <= 0) return null;
  return addMonths(issuedAt, validityMonths);
}

/** 128 bits of randomness, hex-encoded: unguessable verification URLs. */
export function verificationCode(bytes: Uint8Array): string {
  if (bytes.length < 16) throw new RangeError("A verification code needs at least 16 random bytes");
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function certificateValid(
  certificate: { expiresAt: Date | null; revokedAt: Date | null },
  now: Date,
): boolean {
  if (certificate.revokedAt) return false;
  if (certificate.expiresAt && now.getTime() > certificate.expiresAt.getTime()) return false;
  return true;
}
