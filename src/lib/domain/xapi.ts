export type XapiValidation = { ok: true } | { ok: false; errors: string[] };

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function absoluteHttpUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Minimal xAPI 1.0 statement validation: the fields an LRS cannot store
 * without (actor, verb id, object id) and the range rules that make reports
 * trustworthy. Unknown extension fields are allowed, as the spec requires.
 */
export function validateXapiStatement(input: unknown): XapiValidation {
  const errors: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ["Statement must be a JSON object"] };

  const actor = input.actor;
  if (!isRecord(actor)) {
    errors.push("actor is required");
  } else {
    const mbox = actor.mbox;
    const account = actor.account;
    const hasMbox = typeof mbox === "string" && /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mbox);
    const hasAccount = isRecord(account) && typeof account.homePage === "string" && typeof account.name === "string";
    if (!hasMbox && !hasAccount) errors.push("actor needs an mbox (mailto:) or an account");
  }

  const verb = input.verb;
  if (!isRecord(verb) || !absoluteHttpUrl(verb.id)) errors.push("verb.id must be an absolute http(s) IRI");

  const object = input.object;
  if (!isRecord(object) || typeof object.id !== "string" || object.id.trim() === "") errors.push("object.id is required");

  if (input.timestamp !== undefined) {
    const t = new Date(String(input.timestamp));
    if (Number.isNaN(t.getTime())) errors.push("timestamp must be an ISO date");
  }

  const result = input.result;
  if (result !== undefined) {
    if (!isRecord(result)) {
      errors.push("result must be an object");
    } else {
      const score = result.score;
      if (score !== undefined) {
        if (!isRecord(score)) {
          errors.push("result.score must be an object");
        } else {
          const scaled = score.scaled;
          if (scaled !== undefined && (typeof scaled !== "number" || scaled < -1 || scaled > 1)) {
            errors.push("result.score.scaled must be between -1 and 1");
          }
          for (const key of ["raw", "min", "max"] as const) {
            if (score[key] !== undefined && typeof score[key] !== "number") errors.push(`result.score.${key} must be a number`);
          }
        }
      }
      if (result.success !== undefined && typeof result.success !== "boolean") errors.push("result.success must be boolean");
      if (result.completion !== undefined && typeof result.completion !== "boolean") errors.push("result.completion must be boolean");
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true };
}

/** Completion evidence from a stored statement, used to update progress. */
export function statementCompleted(statement: { verb: string; result?: string | null }): boolean {
  if (statement.verb.endsWith("/completed") || statement.verb.endsWith("/passed")) return true;
  if (!statement.result) return false;
  try {
    const result = JSON.parse(statement.result) as { completion?: boolean; success?: boolean };
    return result.completion === true || result.success === true;
  } catch {
    return false;
  }
}
