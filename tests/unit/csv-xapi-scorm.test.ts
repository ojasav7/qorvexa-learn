import { describe, expect, it } from "vitest";
import { parseCsv, parseLearnerCsv } from "../../src/lib/domain/csv";
import { statementCompleted, validateXapiStatement } from "../../src/lib/domain/xapi";
import { parseScormManifest, safeRelativePath, scormAssetPath } from "../../src/lib/domain/scorm";

describe("parseCsv", () => {
  it("handles quotes, commas, escaped quotes and CRLF", () => {
    const rows = parseCsv('email,name\r\n"a@b.co","Doe, Jane"\r\n"c@d.co","He said ""hi"""\r\n');
    expect(rows).toEqual([
      ["email", "name"],
      ["a@b.co", "Doe, Jane"],
      ["c@d.co", 'He said "hi"'],
    ]);
  });

  it("handles embedded newlines inside quotes", () => {
    expect(parseCsv('a,b\n"line1\nline2",c')).toEqual([
      ["a", "b"],
      ["line1\nline2", "c"],
    ]);
  });
});

describe("parseLearnerCsv", () => {
  const roles = ["learner", "instructor", "ta"];

  it("imports valid rows, dedupes by email and normalizes role", () => {
    const result = parseLearnerCsv(
      "email,name,role\nADA@Example.com,Ada,Learner\nada@example.com,Ada Again,instructor\n",
      roles,
    );
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([{ email: "ada@example.com", name: "Ada Again", role: "instructor" }]);
  });

  it("reports bad emails, unknown roles and a missing header", () => {
    const result = parseLearnerCsv("email,role\nnot-an-email,learner\nb@c.co,wizard\n", roles);
    expect(result.rows).toEqual([]);
    expect(result.errors.map((e) => e.line)).toEqual([2, 3]);
    expect(parseLearnerCsv("name\nAda", roles).errors[0]?.message).toContain("Missing email");
  });
});

describe("xAPI validation", () => {
  const base = {
    actor: { mbox: "mailto:ada@example.com" },
    verb: { id: "https://adlnet.gov/expapi/verbs/completed" },
    object: { id: "https://lms.test/lessons/1" },
  };

  it("accepts a minimal valid statement", () => {
    expect(validateXapiStatement(base)).toEqual({ ok: true });
  });

  it("rejects missing or malformed required fields", () => {
    expect(validateXapiStatement(null).ok).toBe(false);
    expect(validateXapiStatement({ ...base, actor: {} }).ok).toBe(false);
    expect(validateXapiStatement({ ...base, verb: { id: "not a uri" } }).ok).toBe(false);
    expect(validateXapiStatement({ ...base, object: { id: "" } }).ok).toBe(false);
    expect(validateXapiStatement({ ...base, timestamp: "yesterday" }).ok).toBe(false);
  });

  it("enforces score range and boolean result fields", () => {
    expect(validateXapiStatement({ ...base, result: { score: { scaled: 1.5 } } }).ok).toBe(false);
    expect(validateXapiStatement({ ...base, result: { score: { scaled: 0.8 }, success: "yes" } }).ok).toBe(false);
    expect(validateXapiStatement({ ...base, result: { score: { scaled: 0.8 }, success: true } }).ok).toBe(true);
  });

  it("derives completion from the verb or result", () => {
    expect(statementCompleted({ verb: "https://adlnet.gov/expapi/verbs/completed" })).toBe(true);
    expect(statementCompleted({ verb: "https://adlnet.gov/expapi/verbs/experienced", result: '{"completion":true}' })).toBe(true);
    expect(statementCompleted({ verb: "https://adlnet.gov/expapi/verbs/experienced", result: "not json" })).toBe(false);
  });
});

describe("SCORM", () => {
  const manifest = `<?xml version="1.0"?>
<manifest identifier="PKG-1" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <organizations default="ORG-1">
    <organization identifier="ORG-1">
      <title>Safety &amp; Compliance</title>
      <item identifier="ITEM-1" identifierref="RES-1">
        <title>Module One</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES-1" type="webcontent" adlcp:scormtype="sco" href="module1/index.html" />
  </resources>
</manifest>`;

  it("parses the title, item and launch href", () => {
    const parsed = parseScormManifest(manifest);
    expect(parsed?.title).toBe("Safety & Compliance");
    expect(parsed?.identifier).toBe("PKG-1");
    expect(parsed?.items[0]?.title).toBe("Module One");
    expect(parsed?.launchHref).toBe("module1/index.html");
  });

  it("rejects non-manifest input", () => {
    expect(parseScormManifest("<html>hi</html>")).toBeNull();
    expect(parseScormManifest("")).toBeNull();
  });

  it("blocks zip-slip, absolute paths, drives and backslashes", () => {
    expect(safeRelativePath("module1/index.html")).toBe("module1/index.html");
    expect(safeRelativePath("../etc/passwd")).toBeNull();
    expect(safeRelativePath("/etc/passwd")).toBeNull();
    expect(safeRelativePath("C:/windows/system32")).toBeNull();
    expect(safeRelativePath("a\\b")).toBeNull();
    expect(scormAssetPath("pkg/1", "../secret")).toBeNull();
    expect(scormAssetPath("pkg/1/", "launch.html")).toBe("pkg/1/launch.html");
  });
});
