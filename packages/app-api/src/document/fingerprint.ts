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
