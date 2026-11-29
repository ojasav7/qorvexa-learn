import { describe, expect, it } from "vitest";
import {
  addMonths,
  certificateEligible,
  certificateValid,
  expiryFrom,
  verificationCode,
} from "../../src/lib/domain/certificates";

describe("certificateEligible", () => {
  it("requires course completion", () => {
    expect(certificateEligible({ courseCompleted: false })).toBe(false);
    expect(certificateEligible({ courseCompleted: true })).toBe(true);
  });

  it("enforces an optional score threshold", () => {
    expect(certificateEligible({ courseCompleted: true, requiredScore: 80, bestScore: 79 })).toBe(false);
    expect(certificateEligible({ courseCompleted: true, requiredScore: 80, bestScore: 80 })).toBe(true);
  });
});

describe("expiry", () => {
  it("clamps month arithmetic instead of rolling over", () => {
    expect(addMonths(new Date("2024-01-31T00:00:00Z"), 1).toISOString()).toBe("2024-02-29T00:00:00.000Z");
    expect(addMonths(new Date("2026-01-31T00:00:00Z"), 1).toISOString()).toBe("2026-02-28T00:00:00.000Z");
  });

  it("treats missing validity as no expiry", () => {
    expect(expiryFrom(new Date("2026-01-01"), null)).toBeNull();
    expect(expiryFrom(new Date("2026-01-01"), 12)?.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("verificationCode", () => {
  it("encodes 128 bits as 32 hex characters", () => {
    const code = verificationCode(new Uint8Array(16).fill(0xab));
    expect(code).toBe("ab".repeat(16));
    expect(code).toHaveLength(32);
  });

  it("refuses less than 128 bits", () => {
    expect(() => verificationCode(new Uint8Array(8))).toThrow(RangeError);
  });
});

describe("certificateValid", () => {
  const now = new Date("2026-06-01T00:00:00Z");

  it("accepts a live certificate", () => {
    expect(certificateValid({ expiresAt: new Date("2027-01-01"), revokedAt: null }, now)).toBe(true);
  });

  it("rejects expired or revoked certificates", () => {
    expect(certificateValid({ expiresAt: new Date("2026-01-01"), revokedAt: null }, now)).toBe(false);
    expect(certificateValid({ expiresAt: null, revokedAt: new Date("2026-05-01") }, now)).toBe(false);
  });
});
