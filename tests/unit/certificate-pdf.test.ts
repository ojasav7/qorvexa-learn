import { describe, expect, it } from "vitest";
import { certificatePdf } from "@/lib/domain/certificate-pdf";

describe("certificatePdf", () => {
  const pdf = Buffer.from(
    certificatePdf({
      learnerName: "Ada (Lovelace) \\ Test",
      courseTitle: "Supply Chain Fundamentals",
      orgName: "Demo Academy",
      issuedAt: new Date("2026-11-28T00:00:00.000Z"),
      code: "abc123",
      verifyUrl: "https://example.test/verify/abc123",
      expiresAt: new Date("2028-11-28T00:00:00.000Z"),
    }),
  ).toString("latin1");

  it("is a structurally valid single-page PDF", () => {
    expect(pdf.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdf).toContain("/Type /Catalog");
    expect(pdf).toContain("/Count 1");
    expect(pdf).toContain("/BaseFont /Helvetica-Bold");
  });

  it("escapes parentheses and backslashes in user-supplied names", () => {
    expect(pdf).toContain("Ada \\(Lovelace\\) \\\\ Test");
  });

  it("includes the certificate facts and a usable xref table", () => {
    expect(pdf).toContain("Supply Chain Fundamentals");
    expect(pdf).toContain("Verification code: abc123");
    expect(pdf).toContain("Issued 2026-11-28");
    expect(pdf).toContain("Expires 2028-11-28");
    const offsets = [...pdf.matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(6);
    offsets.forEach((offset, index) => {
      expect(pdf.slice(offset, offset + `${index + 1} 0 obj`.length)).toBe(`${index + 1} 0 obj`);
    });
  });

  it("replaces characters Helvetica cannot represent instead of corrupting the file", () => {
    const cyrillic = Buffer.from(
      certificatePdf({
        learnerName: "Иван",
        courseTitle: "Курс",
        orgName: "Org",
        issuedAt: new Date(),
        code: "x",
        verifyUrl: "https://example.test/verify/x",
      }),
    ).toString("latin1");
    expect(cyrillic).toContain("????");
    expect(cyrillic.trimEnd().endsWith("%%EOF")).toBe(true);
  });
});
