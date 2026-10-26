import { parseHotkey } from "./hotkey-parser";

export const OVERRIDES_STORAGE_KEY = "basalt.hotkey-overrides";
export const MIGRATED_STORAGE_KEY = "basalt.hotkey-overrides.migrated";

export interface HotkeyStorageAdapter {
  load(): Record<string, string[]> | null;
  save(data: Record<string, string[]>): void;
}

let activeAdapter: HotkeyStorageAdapter | null = null;

export function setHotkeyStorageAdapter(adapter: HotkeyStorageAdapter | null): void {
  activeAdapter = adapter;
}

export function getHotkeyStorageAdapter(): HotkeyStorageAdapter | null {
  return activeAdapter;
}

/**
 * Migrates legacy localStorage overrides into modern multi-hotkey schema.
 * Returns the migrated map or null if no legacy storage existed.
 */
export function migrateLegacyLocalStorage(): {
  overrides: Record<string, string>;
  unbound: string[];
} | null {
  if (typeof localStorage === "undefined") return null;

  try {
    const raw = localStorage.getItem(OVERRIDES_STORAGE_KEY);
    if (!raw) return null;

    const data = JSON.parse(raw) as {
      overrides?: Record<string, string>;
      unbound?: string[];
    };

    const validOverrides: Record<string, string> = {};
    for (const [id, key] of Object.entries(data.overrides ?? {})) {
      if (typeof key === "string" && parseHotkey(key).key) {
        validOverrides[id] = key;
      }
    }

    const unbound = Array.isArray(data.unbound) ? data.unbound : [];

    // Mark as migrated
    localStorage.setItem(MIGRATED_STORAGE_KEY, raw);

    return {
      overrides: validOverrides,
      unbound,
    };
  } catch {
    return null;
  }
}
