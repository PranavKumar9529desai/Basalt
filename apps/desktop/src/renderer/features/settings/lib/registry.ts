import { signal, type ReadonlySignal } from "@workspace/utils/pure";
import type { SettingSectionDef, SettingsGroup } from "../types";

/**
 * SettingsRegistry — dynamic settings-tab registry (ADR-030 / ADR-0151).
 *
 * Same pattern as ViewRegistry (ADR-011): sections register by string id; the
 * native sidebar and panel render whatever is registered. Signals notify the
 * nav the moment a plugin registers/unregisters its tab (enabling the
 * Obsidian behavior: enabling a core plugin adds its tab instantly, disabling
 * it removes the tab).
 *
 * Lifecycle contract:
 * - A plugin calls `settingsRegistry.register(...)` on load/enable.
 * - Disabling a plugin calls `settingsRegistry.unregister(id)` — the modal
 *   store falls back to "general" if that section was active.
 */
const sectionsSignal = signal<readonly SettingSectionDef[]>([]);

export const settingsSectionsSignal: ReadonlySignal<
  readonly SettingSectionDef[]
> = sectionsSignal;

function sortSections(
  sections: readonly SettingSectionDef[],
): SettingSectionDef[] {
  const groupRank: Record<SettingsGroup, number> = {
    options: 0,
    "core-plugins": 1,
    "community-plugins": 2,
  };
  return [...sections].sort((a, b) => {
    const g = groupRank[a.group] - groupRank[b.group];
    if (g !== 0) return g;
    return (
      (a.order ?? Number.MAX_SAFE_INTEGER) -
      (b.order ?? Number.MAX_SAFE_INTEGER)
    );
  });
}

/** Imperative API — for plugin lifecycle code (module scope, effects). */
export const settingsRegistry = {
  register(section: SettingSectionDef): void {
    const current = sectionsSignal.peek();
    const exists = current.some((s) => s.id === section.id);
    if (exists) {
      console.warn(
        `Settings section "${section.id}" already registered. Overwriting.`,
      );
    }
    sectionsSignal.set([
      ...current.filter((s) => s.id !== section.id),
      section,
    ]);
  },
  unregister(id: string): void {
    sectionsSignal.update((current) =>
      current.filter((s) => s.id !== id),
    );
  },
  getAll(): SettingSectionDef[] {
    return sortSections(sectionsSignal.peek());
  },
  /** Subscribe to register/unregister changes; returns the disposer. */
  subscribe(listener: () => void): () => void {
    return sectionsSignal.subscribe(() => listener());
  },
  /** Reset the registry (isolated tests). */
  resetForTest(): void {
    sectionsSignal.set([]);
  },
};

/** Sections in nav order: group first, then `order`, then registration order. */
export function getEnabledSections(): SettingSectionDef[] {
  return sortSections(sectionsSignal.get()).filter((s) =>
    s.isEnabled ? s.isEnabled() : true,
  );
}
