/** Parsed wiki-link target: note path plus optional `#Heading`/`#^id`. */
export interface WikiLinkTarget {
  /** Note path/name; empty for a same-note `[[#Heading]]` link. */
  path: string;
  /** `#Heading` or `#^block-id` part, without the leading `#`. */
  subpath?: string;
}

export function parseWikiLinkTarget(inner: string): WikiLinkTarget | null {
  const noAlias = inner.split("|")[0];
  const hash = noAlias.indexOf("#");
  const path = (hash >= 0 ? noAlias.slice(0, hash) : noAlias).trim();
  const subpath = hash >= 0 ? noAlias.slice(hash + 1).trim() : "";
  if (!path && !subpath) return null;
  return { path, ...(subpath ? { subpath } : {}) };
}

export function normalizeWikiLinkTarget(inner: string): string | null {
  return parseWikiLinkTarget(inner)?.path || null;
}
