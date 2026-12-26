function stableStringify(
  value: unknown,
  ancestors: Set<object>,
): string | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? String(value);
  }
  if (ancestors.has(value)) return '"[circular]"';
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return `[${value
        .map((item) => stableStringify(item, ancestors) ?? "null")
        .join(",")}]`;
    }
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys
      .map(
        (key) =>
          `${JSON.stringify(key)}:${stableStringify(record[key], ancestors)}`,
      )
      .join(",")}}`;
  } finally {
    ancestors.delete(value);
  }
}

/**
 * Key-order-insensitive JSON fingerprint of a payload. Disk reads and
 * in-memory serializations reach the same fingerprint for the same
 * document even when object key order or `undefined` fields differ.
 */
export function stableDocumentFingerprint(value: unknown): string {
  try {
    return stableStringify(value, new Set()) ?? "undefined";
  } catch {
    return String(value);
  }
}

function fnv1aHex(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/** Bounded head/mid/tail sample fingerprint of a text of `length`. */
function sampledFingerprint(
  length: number,
  slice: (from: number, to: number) => string,
): string {
  if (length <= 128) return fnv1aHex(slice(0, length));
  const mid = Math.floor(length / 2) - 32;
  return fnv1aHex(slice(0, 64) + slice(mid, mid + 64) + slice(length - 64, length));
}

function parseFingerprint(fingerprint: string): {
  length: number;
  hash: string;
  sample: string | undefined;
} | null {
  const [len, hash, sample] = fingerprint.split(":");
  const length = Number(len);
  if (hash === undefined || !Number.isInteger(length) || length < 0) return null;
  return { length, hash, sample };
}

/** Fingerprint of the exact text last committed to disk (length + FNV-1a
 * hash + bounded sample hash). Editing back to these bytes matches disk
 * again: dirty clears and the redundant write is skipped (ADR-0140/28).
 * Matches the Rust `saved_text_fingerprint` implementation. */
export function savedTextFingerprint(text: string): string {
  const sample = sampledFingerprint(text.length, (f, t) => text.slice(f, t));
  return `${text.length}:${fnv1aHex(text)}:${sample}`;
}

/** Length encoded in a saved-text fingerprint, if it is one. */
export function savedTextFingerprintLength(
  fingerprint: string,
): number | undefined {
  return parseFingerprint(fingerprint)?.length;
}

/** True when `text` is byte-identical to the saved-text fingerprint. */
export function matchesSavedTextFingerprint(
  fingerprint: string | undefined,
  text: string,
): boolean {
  if (fingerprint === undefined) return false;
  const parsed = parseFingerprint(fingerprint);
  // Length pre-reject: a different length gives a different fingerprint,
  // so the O(N) hash is skipped entirely.
  if (!parsed || parsed.length !== text.length) return false;
  return fnv1aHex(text) === parsed.hash;
}

/** Structural subset of CodeMirror's `Text` used for the edit hot path. */
export interface SavedTextDocument {
  readonly length: number;
  sliceString(from: number, to?: number): string;
  toString(): string;
}

/** Doc-side saved match: length + bounded sample reject without materializing
 * the document; only the full-hash confirmation calls `toString()` (ADR-0140/26). */
export function matchesSavedDocumentFingerprint(
  fingerprint: string | undefined,
  doc: SavedTextDocument,
): boolean {
  if (fingerprint === undefined) return false;
  const parsed = parseFingerprint(fingerprint);
  if (!parsed || doc.length !== parsed.length) return false;
  if (
    parsed.sample !== undefined &&
    sampledFingerprint(doc.length, (f, t) => doc.sliceString(f, t)) !==
      parsed.sample
  ) {
    return false;
  }
  return fnv1aHex(doc.toString()) === parsed.hash;
}
