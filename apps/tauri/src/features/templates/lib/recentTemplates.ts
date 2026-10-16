const STORAGE_KEY = "basalt.recent-templates";
const MAX_RECENT_TEMPLATES = 10;

let memoryRecents: string[] | null = null;

export function getRecentTemplates(): string[] {
  if (memoryRecents !== null) {
    return [...memoryRecents];
  }
  try {
    const raw =
      typeof window !== "undefined" && window.localStorage
        ? window.localStorage.getItem(STORAGE_KEY)
        : null;
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memoryRecents = parsed
          .filter((item): item is string => typeof item === "string")
          .slice(0, MAX_RECENT_TEMPLATES);
        return [...memoryRecents];
      }
    }
  } catch {
    // Storage unavailable — fall back to memory
  }
  memoryRecents = [];
  return [];
}

export function recordRecentTemplate(name: string): void {
  const current = getRecentTemplates().filter((n) => n !== name);
  memoryRecents = [name, ...current].slice(0, MAX_RECENT_TEMPLATES);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryRecents));
    }
  } catch {
    // Storage full or unavailable — recents are best effort
  }
}

export function clearRecentTemplates(): void {
  memoryRecents = [];
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}
