import { describe, expect, it } from "vitest";
import { applyPercentOff, entitlementActive, formatMinor, refundAmount } from "../../src/lib/domain/money";
import { can, canManageCourse, isRole, lessonVisibleTo, sameOrg } from "../../src/lib/domain/access";

describe("money", () => {
  it("applies a coupon in integer cents and clamps input", () => {
    expect(applyPercentOff(1999, 25)).toBe(1499);
    expect(applyPercentOff(1000, -5)).toBe(1000);
    expect(applyPercentOff(1000, 150)).toBe(0);
  });

  it("never refunds more than was paid", () => {
    expect(refundAmount(5000)).toBe(5000);
    expect(refundAmount(5000, 2000)).toBe(3000);
    expect(refundAmount(5000, 9000)).toBe(0);
  });

  it("formats minor units using the product currency", () => {
    expect(formatMinor(1234, "USD")).toBe("$12.34");
  });

  it("derives entitlement from paid rows only", () => {
    expect(entitlementActive([{ status: "refunded" }])).toBe(false);
    expect(entitlementActive([{ status: "refunded" }, { status: "paid" }])).toBe(true);
  });
});

describe("rbac", () => {
  it("denies unknown roles and unknown actions", () => {
    expect(can("ghost", "content:read")).toBe(false);
    expect(isRole("learner")).toBe(true);
    expect(isRole("superuser")).toBe(false);
  });

  it("grants learners read-only access", () => {
    expect(can("learner", "content:read")).toBe(true);
    expect(can("learner", "course:publish")).toBe(false);
    expect(can("learner", "grade:write")).toBe(false);
  });

  it("grants instructors course and grading rights but not org admin", () => {
    expect(can("instructor", "course:publish")).toBe(true);
    expect(can("instructor", "grade:write")).toBe(true);
    expect(can("instructor", "org:manage")).toBe(false);
  });

  it("scopes instructor course management to their own courses", () => {
    expect(canManageCourse("instructor", "u1", "u1")).toBe(true);
    expect(canManageCourse("instructor", "u1", "u2")).toBe(false);
    expect(canManageCourse("admin", "u1", "u2")).toBe(true);
    expect(canManageCourse("ta", "u1", "u1")).toBe(false);
  });

  it("blocks cross-tenant access", () => {
    expect(sameOrg("org1", "org1")).toBe(true);
    expect(sameOrg("org1", "org2")).toBe(false);
    expect(sameOrg("", "")).toBe(false);
  });
});

describe("lesson visibility", () => {
  it("lets staff and previews through", () => {
    expect(lessonVisibleTo({ isPreview: false, enrolled: false, released: false, role: "instructor" })).toBe(true);
    expect(lessonVisibleTo({ isPreview: true, enrolled: false, released: false, role: "learner" })).toBe(true);
  });

  it("requires enrollment and release for learners", () => {
    expect(lessonVisibleTo({ isPreview: false, enrolled: true, released: false, role: "learner" })).toBe(false);
    expect(lessonVisibleTo({ isPreview: false, enrolled: true, released: true, role: "learner" })).toBe(true);
  });
});
