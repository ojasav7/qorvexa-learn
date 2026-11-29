/**
 * Link and embed guards. Course authors are trusted-ish, but an embed lesson is
 * rendered in every learner's browser and the server may fetch lesson media, so
 * a private address must never be accepted (SSRF + intranet probing).
 */
export function isPublicHttpUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return false;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return false;
  if (host === "::1" || host === "0.0.0.0" || host === "::") return false;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
  if (/^(fc|fd)[0-9a-f]{0,2}:/.test(host) || host.startsWith("fe80:")) return false;
  return true;
}
