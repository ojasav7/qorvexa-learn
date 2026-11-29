export type ScormItem = { identifier: string; title: string; href: string | null };

export type ScormManifest = {
  title: string;
  identifier: string;
  launchHref: string | null;
  items: ScormItem[];
};

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * Rejects absolute paths, traversal, backslashes, drive letters and control
 * characters — the zip-slip and remote-script holes in a SCORM package.
 */
export function safeRelativePath(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  if (/[\u0000-\u001f\\]/.test(value)) return null;
  if (value.startsWith("/") || /^[a-zA-Z]:/.test(value) || value.startsWith("//")) return null;
  const parts = value.split("/");
  if (parts.some((p) => p === ".." || p === ".")) return null;
  return parts.filter((p) => p !== "").join("/") || null;
}

/**
 * Minimal SCORM 1.2 manifest reader (no XML dependency): title, identifier,
 * every item and the first safe launch href. Malformed XML is rejected rather
 * than half-imported.
 */
export function parseScormManifest(xml: string): ScormManifest | null {
  if (typeof xml !== "string" || !xml.includes("<manifest")) return null;
  const attr = (tag: string, name: string): string | null => {
    const match = new RegExp(`<${tag}\\b[^>]*\\b${name}\\s*=\\s*"([^"]*)"`, "i").exec(xml);
    return match?.[1] ? decodeEntities(match[1]) : null;
  };
  const identifier = attr("manifest", "identifier") ?? "";
  const orgTitle = new RegExp("<organization\\b[^>]*>[\\s\\S]*?<title>([\\s\\S]*?)</title>", "i").exec(xml)?.[1];
  const firstTitle = new RegExp("<item\\b[^>]*>[\\s\\S]*?<title>([\\s\\S]*?)</title>", "i").exec(xml)?.[1];
  const title = decodeEntities((orgTitle ?? firstTitle ?? "SCORM package").trim());

  // SCORM 1.2 keeps the launch href on <resource href="...">; items point at
  // resources by identifierref. Resolve both so the launch URL is never guessed.
  const resources = new Map<string, string>();
  const resourceRegex = /<resource\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  while ((match = resourceRegex.exec(xml))) {
    const attrs = match[1] ?? "";
    const id = /\bidentifier\s*=\s*"([^"]*)"/i.exec(attrs)?.[1];
    const href = /\bhref\s*=\s*"([^"]*)"/i.exec(attrs)?.[1];
    if (id && href) resources.set(decodeEntities(id), decodeEntities(href));
  }

  const items: ScormItem[] = [];
  const itemRegex = /<item\b([^>]*)>([\s\S]*?)<\/item>/gi;
  while ((match = itemRegex.exec(xml))) {
    const attrs = match[1] ?? "";
    const body = match[2] ?? "";
    const itemId = /\bidentifier\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ?? "";
    const itemTitle = /<title>([\s\S]*?)<\/title>/i.exec(body)?.[1];
    const ref = /\bidentifierref\s*=\s*"([^"]*)"/i.exec(attrs)?.[1];
    const href = ref ? resources.get(decodeEntities(ref)) : undefined;
    items.push({
      identifier: decodeEntities(itemId),
      title: decodeEntities((itemTitle ?? itemId).trim()),
      href: href ? safeRelativePath(href) : null,
    });
  }

  const launchHref = items.find((i) => i.href)?.href ?? [...resources.values()].map((h) => safeRelativePath(h)).find(Boolean) ?? null;
  return { title, identifier, launchHref, items };
}

/** Only files inside the extracted package may be served. */
export function scormAssetPath(packageRoot: string, requested: string): string | null {
  const safe = safeRelativePath(requested);
  if (!safe) return null;
  return `${packageRoot.replace(/\/+$/, "")}/${safe}`;
}
