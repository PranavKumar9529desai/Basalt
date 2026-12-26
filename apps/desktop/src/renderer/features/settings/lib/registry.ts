import { signal } from "@workspace/utils/pure";
import type { SettingSectionDef, SettingsGroup } from "../types";

export interface SettingsRegistry {
  readonly sectionsSignal: ReturnType<typeof signal<readonly SettingSectionDef[]>>;
  register(section: SettingSectionDef): void;
  unregister(id: string): void;
  getAll(): SettingSectionDef[];
  getEnabled(): SettingSectionDef[];
  subscribe(listener: () => void): () => void;
  resetForTest(): void;
  dispose(): void;
}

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

/**
 * Host-owned settings section registry (ADR-030 / ADR-0151): sections register
 * by string id; the native sidebar and panel render whatever is registered.
 */
export function createSettingsRegistry(): SettingsRegistry {
  const sectionsSignal = signal<readonly SettingSectionDef[]>([]);
  return {
    sectionsSignal,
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
    getEnabled(): SettingSectionDef[] {
      return sortSections(sectionsSignal.get()).filter((s) =>
        s.isEnabled ? s.isEnabled() : true,
      );
    },
    subscribe(listener: () => void): () => void {
      return sectionsSignal.subscribe(() => listener());
    },
    resetForTest(): void {
      sectionsSignal.set([]);
    },
    dispose(): void {
      sectionsSignal.set([]);
    },
  };
}
