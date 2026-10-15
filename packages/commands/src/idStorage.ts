const memory = new Map<string, string[]>();

export function readStoredIds(key: string): string[] {
  try {
    const value = localStorage.getItem(key);
    const parsed: unknown = value === null ? memory.get(key) ?? [] : JSON.parse(value);
    return Array.isArray(parsed)
      ? [...new Set(parsed.filter((id): id is string => typeof id === "string"))]
      : [];
  } catch {
    return [...(memory.get(key) ?? [])];
  }
}

export function writeStoredIds(key: string, ids: string[]): void {
  memory.set(key, ids);
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Keep session state when storage is unavailable.
  }
}
