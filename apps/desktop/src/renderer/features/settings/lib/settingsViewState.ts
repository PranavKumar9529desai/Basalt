/**
 * Shared reactive state for one Settings view leaf (ADR-030 / ADR-0151):
 * active section + deep-search query, live section list, automatic fallback
 * when a plugin section disappears, and search auto-jump when the active
 * section has no matches. Pure signals — no modal/store globals.
 */
import {
  computed,
  signal,
  type ReadonlySignal,
} from "@workspace/utils/pure";
import type { SettingSectionDef } from "../types";
import type { SettingsRegistry } from "./registry";
import { firstMatchingSection, sectionHitCount } from "./settingsSearch";
import type { SettingsDataStore } from "./settings-data";

export interface SettingsViewControllerOptions {
  readonly registry: SettingsRegistry;
  readonly settingsData: SettingsDataStore;
  readonly initialSection?: string;
  readonly onChange?: (sectionId: string) => void;
}

export interface SettingsViewController {
  readonly activeSection: ReadonlySignal<string>;
  readonly searchQuery: ReadonlySignal<string>;
  readonly sections: ReadonlySignal<readonly SettingSectionDef[]>;
  setActiveSection(sectionId: string): void;
  setSearchQuery(query: string): void;
  dispose(): void;
}

export function createSettingsViewController(
  options: SettingsViewControllerOptions,
): SettingsViewController {
  const { registry, settingsData, onChange } = options;
  const activeSection = signal(options.initialSection ?? "general");
  const searchQuery = signal("");
  const settingsRevision = signal(0);
  let disposed = false;

  const sections = computed<readonly SettingSectionDef[]>(() => {
    settingsRevision.get();
    return registry.getEnabled();
  });

  const commitActive = (sectionId: string): void => {
    if (activeSection.peek() === sectionId) return;
    activeSection.set(sectionId);
    onChange?.(sectionId);
  };

  const resolveActive = (): void => {
    if (disposed) return;
    const list = sections.get();
    if (list.length === 0) return;
    let next = activeSection.peek();
    if (!list.some((section) => section.id === next)) {
      next =
        list.find((section) => section.id === "general")?.id ?? list[0]!.id;
    }
    const query = searchQuery.peek().trim().toLowerCase();
    if (query) {
      const current = list.find((section) => section.id === next);
      if (!current || sectionHitCount(current, query) === 0) {
        const match = firstMatchingSection(list, query);
        if (match) next = match.id;
      }
    }
    commitActive(next);
  };

  const unsubscribeSettings = settingsData.subscribe(() => {
    if (disposed) return;
    settingsRevision.update((value) => value + 1);
    resolveActive();
  });
  const unsubscribeRegistry = registry.subscribe(() => {
    if (!disposed) resolveActive();
  });

  resolveActive();

  return {
    activeSection,
    searchQuery,
    sections,
    setActiveSection(sectionId: string): void {
      if (disposed) return;
      const list = sections.get();
      const valid =
        list.length === 0 || list.some((section) => section.id === sectionId);
      if (valid) {
        commitActive(sectionId);
        return;
      }
      const fallback =
        list.find((section) => section.id === "general")?.id ??
        list[0]!.id;
      commitActive(fallback);
    },
    setSearchQuery(query: string): void {
      if (disposed) return;
      searchQuery.set(query);
      resolveActive();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      unsubscribeSettings();
      unsubscribeRegistry();
    },
  };
}
