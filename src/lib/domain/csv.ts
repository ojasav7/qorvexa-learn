/** RFC 4180-ish CSV parser: quoted fields, escaped quotes, CRLF, embedded newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\r") {
      if (source[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

export type LearnerRow = { email: string; name: string; role: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Parses a learner import CSV with a required email column and optional
 * name/role. Duplicate emails are dropped (last wins) and invalid rows are
 * returned with their line number instead of silently disappearing.
 */
export function parseLearnerCsv(text: string, allowedRoles: readonly string[]): {
  rows: LearnerRow[];
  errors: { line: number; message: string }[];
} {
  const [header, ...body] = parseCsv(text);
  const errors: { line: number; message: string }[] = [];
  if (!header) return { rows: [], errors: [{ line: 1, message: "Empty file" }] };
  const columns = header.map((h) => h.trim().toLowerCase());
  const emailIndex = columns.indexOf("email");
  if (emailIndex === -1) return { rows: [], errors: [{ line: 1, message: "Missing email column" }] };
  const nameIndex = columns.indexOf("name");
  const roleIndex = columns.indexOf("role");
  const byEmail = new Map<string, LearnerRow>();

  body.forEach((cells, offset) => {
    const line = offset + 2;
    const email = (cells[emailIndex] ?? "").trim().toLowerCase();
    if (!EMAIL.test(email)) {
      errors.push({ line, message: `Invalid email: "${email}"` });
      return;
    }
    const role = (roleIndex >= 0 ? (cells[roleIndex] ?? "").trim().toLowerCase() : "learner") || "learner";
    if (!allowedRoles.includes(role)) {
      errors.push({ line, message: `Unknown role: "${role}"` });
      return;
    }
    byEmail.set(email, { email, name: (nameIndex >= 0 ? (cells[nameIndex] ?? "").trim() : "") || email.split("@")[0] || email, role });
  });

  return { rows: [...byEmail.values()], errors };
}
