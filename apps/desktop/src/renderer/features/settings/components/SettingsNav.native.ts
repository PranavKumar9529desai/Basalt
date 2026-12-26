/**
 * Native Settings navigation sidebar (ADR-030 §4 / ADR-0151): grouped section
 * list with active pill, icons, deep-search hit counts, and live filtering.
 * Search input lives outside the rebuilt list so focus is preserved.
 */
import { createIconSvg } from "@workspace/icons";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import { cn } from "@workspace/ui/lib/utils";
import {
  DisposableStore,
  effect,
  signal,
} from "@workspace/utils/pure";
import {
  createSettingsRegistry,
  type SettingsRegistry,
} from "../lib/registry";
import { CORE_SPECS, specMatches } from "../lib/specs";
import {
  createSettingsDataStore,
  type SettingsDataStore,
} from "../lib/settings-data";
import {
  createSettingsModalStore,
  type SettingsModalController,
} from "../store";
import type { SettingSectionDef, SettingsGroup } from "../types";
import { mountSettingsSearch } from "./layout/nativeSearch";

const GROUP_LABELS: Record<SettingsGroup, string> = Object.freeze({
  options: "Options",
  "core-plugins": "Core plugins",
  "community-plugins": "Community plugins",
});

const GROUP_EMPTY: Partial<Record<SettingsGroup, string>> = Object.freeze({
  "core-plugins": "No core plugin settings yet",
  "community-plugins": "No community plugins installed",
});

const GROUPS: readonly SettingsGroup[] = [
  "options",
  "core-plugins",
  "community-plugins",
];

interface GroupShell {
  readonly emptyEl: HTMLParagraphElement;
  readonly listEl: HTMLDivElement;
}

interface SectionRecord {
  readonly section: SettingSectionDef;
  readonly button: ReturnType<typeof mountVanillaButton>;
  readonly countEl: HTMLSpanElement;
}

function sectionSignature(sections: readonly SettingSectionDef[]): string {
  return sections
    .map(
      (s) =>
        `${s.id}\u0000${s.label}\u0000${s.group}\u0000${s.icon}\u0000${s.order ?? ""}`,
    )
    .join("\u0001");
}

function hitCountFor(section: SettingSectionDef, q: string): number {
  if (!q) return 0;
  let count = section.label.toLowerCase().includes(q) ? 1 : 0;
  const specs = section.specs ?? CORE_SPECS[section.id] ?? [];
  for (const spec of specs) {
    if (specMatches(spec, q)) count += 1;
  }
  return count;
}

function sectionButtonClass(active: boolean): string {
  return cn(
    "w-full justify-start gap-2.5 rounded-md px-2 sat-type-body font-normal",
    active
      ? "font-medium bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)] text-[var(--sat-text-primary)]"
      : "text-[var(--sat-text-muted)] hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_6%,transparent)] hover:text-[var(--sat-text-primary)]",
  );
}

export interface NativeSettingsNavOptions {
  autoFocusSearch?: boolean;
  store?: SettingsModalController;
  settingsData?: SettingsDataStore;
  registry?: SettingsRegistry;
}

export interface NativeSettingsNavHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

export function mountSettingsNav(
  containerEl: HTMLElement,
  options: NativeSettingsNavOptions = {},
): NativeSettingsNavHandle {
  const disposables = new DisposableStore();
  const settingsModal = options.store ?? createSettingsModalStore();
  const ownedSettingsData = options.settingsData
    ? null
    : createSettingsDataStore();
  const settingsData = options.settingsData ?? ownedSettingsData!;
  const ownedRegistry = options.registry ? null : createSettingsRegistry();
  const registry = options.registry ?? ownedRegistry!;
  if (!options.store) disposables.add(() => settingsModal.dispose());
  if (ownedSettingsData) disposables.add(() => ownedSettingsData.dispose());
  if (ownedRegistry) disposables.add(() => ownedRegistry.dispose());
  const modalState = settingsModal.getState();
  const activeSig = signal(modalState.activeSection);
  const querySig = signal(modalState.searchQuery);
  const settingsVersionSig = signal(0);
  let destroyed = false;

  const root = document.createElement("aside");
  root.className =
    "flex h-full w-[240px] shrink-0 flex-col border-r border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]";

  const searchWrap = document.createElement("div");
  searchWrap.className = "px-3 pt-3";
  root.appendChild(searchWrap);
  const search = mountSettingsSearch(searchWrap, {
    value: modalState.searchQuery,
    ariaLabel: "Search settings",
    placeholder: "Search settings...",
    clearLabel: "Clear settings search",
    autoFocus: options.autoFocusSearch ?? true,
    onValueChange: (next) => {
      settingsModal.getState().setSearchQuery(next);
    },
  });
  disposables.add(() => search.destroy());

  const nav = document.createElement("nav");
  nav.className = "flex-1 overflow-y-auto px-3 pb-3";
  root.appendChild(nav);

  const shells = new Map<SettingsGroup, GroupShell>();
  for (const group of GROUPS) {
    const groupEl = document.createElement("div");
    groupEl.className = "py-3";
    const heading = document.createElement("div");
    heading.className =
      "px-3 py-2 sat-type-compact font-semibold text-[var(--sat-text-muted)] select-none";
    heading.textContent = GROUP_LABELS[group];
    const emptyEl = document.createElement("p");
    emptyEl.className =
      "px-3 py-1 sat-type-compact italic text-[var(--sat-text-muted)]";
    const listEl = document.createElement("div");
    listEl.className = "flex flex-col gap-1";
    groupEl.append(heading, emptyEl, listEl);
    nav.appendChild(groupEl);
    shells.set(group, { emptyEl, listEl });
  }

  let records: SectionRecord[] = [];
  let lastSignature = "";

  const destroyRecords = () => {
    for (const record of records) {
      record.button.destroy();
      record.button.element.remove();
    }
    records = [];
  };

  const rebuild = (sections: readonly SettingSectionDef[]) => {
    destroyRecords();
    const activeId = activeSig.peek();
    const q = querySig.peek().trim().toLowerCase();
    for (const group of GROUPS) {
      const shell = shells.get(group)!;
      const groupSections = sections.filter((s) => s.group === group);
      let visibleCount = 0;
      for (const section of groupSections) {
        const active = section.id === activeId;
        const button = mountVanillaButton({
          type: "button",
          className: sectionButtonClass(active),
          attributes: {
            "aria-current": active ? "true" : undefined,
            "data-section-id": section.id,
          },
          onClick: () => {
            settingsModal.getState().setActiveSection(section.id);
          },
        });
        const iconWrap = document.createElement("span");
        iconWrap.className =
          "flex h-4 w-4 shrink-0 items-center justify-center";
        const icon = createIconSvg(section.icon, { size: 16 });
        if (icon) iconWrap.appendChild(icon);
        const labelSpan = document.createElement("span");
        labelSpan.className = "truncate";
        labelSpan.textContent = section.label;
        const countEl = document.createElement("span");
        countEl.className =
          "ml-auto rounded bg-[var(--sat-surface-3)] px-1.5 py-0.5 font-mono sat-type-micro text-[var(--sat-text-muted)]";
        button.element.append(iconWrap, labelSpan, countEl);
        shell.listEl.appendChild(button.element);
        const count = hitCountFor(section, q);
        const visible = !q || count > 0;
        if (visible) visibleCount += 1;
        button.element.hidden = !visible;
        countEl.hidden = !(q && count > 0);
        countEl.textContent = String(count);
        records.push({ section, button, countEl });
      }
      shell.emptyEl.textContent = GROUP_EMPTY[group] ?? "";
      shell.emptyEl.hidden = visibleCount > 0;
    }
  };

  const applyState = () => {
    const activeId = activeSig.get();
    const q = querySig.get().trim().toLowerCase();
    for (const record of records) {
      const active = record.section.id === activeId;
      record.button.update({
        className: sectionButtonClass(active),
        attributes: {
          "aria-current": active ? "true" : undefined,
          "data-section-id": record.section.id,
        },
      });
      const count = hitCountFor(record.section, q);
      const visible = !q || count > 0;
      record.button.element.hidden = !visible;
      record.countEl.hidden = !(q && count > 0);
      record.countEl.textContent = String(count);
    }
    for (const group of GROUPS) {
      const shell = shells.get(group)!;
      const visibleCount = records.filter(
        (r) => r.section.group === group && !r.button.element.hidden,
      ).length;
      shell.emptyEl.hidden = visibleCount > 0;
    }
  };

  const renderEffect = effect(() => {
    const settingsVersion = settingsVersionSig.get();
    void settingsVersion;
    const sections = registry.getEnabled();
    const signature = sectionSignature(sections);
    if (signature !== lastSignature) {
      lastSignature = signature;
      rebuild(sections);
    }
    applyState();
  });
  disposables.add(() => renderEffect.dispose());

  const unsubscribeModal = settingsModal.subscribe((state, prev) => {
    if (state.activeSection !== prev.activeSection) {
      activeSig.set(state.activeSection);
    }
    if (state.searchQuery !== prev.searchQuery) {
      querySig.set(state.searchQuery);
      search.setValue(state.searchQuery);
    }
  });
  disposables.add(unsubscribeModal);
  const unsubscribeSettings = settingsData.subscribe(() => {
    if (!destroyed) settingsVersionSig.update((v) => v + 1);
  });
  disposables.add(unsubscribeSettings);

  containerEl.appendChild(root);

  return {
    element: root,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      destroyRecords();
      disposables.dispose();
      root.remove();
    },
  };
}
