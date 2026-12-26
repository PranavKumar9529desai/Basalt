/**
 * Native Settings navigation sidebar (ADR-030 §4 / ADR-0151): borderless
 * floating grouped section list with OKLCH wash active/hover pills, icons,
 * deep-search hit counts, and live filtering. Search input lives outside the
 * rebuilt list so focus is preserved.
 */
import { createIconSvg } from "@workspace/icons";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import { cn } from "@workspace/ui/lib/utils";
import {
  DisposableStore,
  effect,
} from "@workspace/utils/pure";
import {
  createSettingsRegistry,
  type SettingsRegistry,
} from "../lib/registry";
import { sectionHitCount } from "../lib/settingsSearch";
import {
  createSettingsDataStore,
  type SettingsDataStore,
} from "../lib/settings-data";
import {
  createSettingsViewController,
  type SettingsViewController,
} from "../lib/settingsViewState";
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
  readonly groupEl: HTMLDivElement;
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

function sectionButtonClass(active: boolean): string {
  return cn(
    "flex h-8 w-full cursor-pointer items-center justify-start gap-2.5 rounded-[var(--sat-radius-md)] px-2.5 text-left sat-type-body font-normal outline-hidden transition-colors focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
    active
      ? "bg-[var(--sat-wash-active)] font-medium text-[var(--sat-text-primary)]"
      : "text-[var(--sat-text-muted)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)]",
  );
}

export interface NativeSettingsNavOptions {
  autoFocusSearch?: boolean;
  controller?: SettingsViewController;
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
  const ownedController = !options.controller;
  const ownedSettingsData =
    ownedController && !options.settingsData ? createSettingsDataStore() : null;
  const ownedRegistry =
    ownedController && !options.registry ? createSettingsRegistry() : null;
  const registry = options.registry ?? ownedRegistry!;
  const settingsData = options.settingsData ?? ownedSettingsData!;
  const controller =
    options.controller ??
    createSettingsViewController({ registry, settingsData });
  if (ownedController) disposables.add(() => controller.dispose());
  if (ownedSettingsData) disposables.add(() => ownedSettingsData.dispose());
  if (ownedRegistry) disposables.add(() => ownedRegistry.dispose());
  let destroyed = false;

  const root = document.createElement("aside");
  root.setAttribute("data-settings-nav", "");
  root.className = "flex h-full w-[232px] shrink-0 flex-col px-1 pt-2";

  const searchWrap = document.createElement("div");
  searchWrap.className = "px-1 pb-1";
  root.appendChild(searchWrap);
  const search = mountSettingsSearch(searchWrap, {
    value: controller.searchQuery.peek(),
    ariaLabel: "Search settings",
    placeholder: "Search settings...",
    clearLabel: "Clear settings search",
    autoFocus: options.autoFocusSearch ?? true,
    onValueChange: (next) => {
      controller.setSearchQuery(next);
    },
  });
  disposables.add(() => search.destroy());

  const nav = document.createElement("nav");
  nav.className = "flex-1 overflow-y-auto px-1 pb-6";
  nav.setAttribute("aria-label", "Settings sections");
  root.appendChild(nav);

  const shells = new Map<SettingsGroup, GroupShell>();
  for (const group of GROUPS) {
    const groupEl = document.createElement("div");
    groupEl.className = "py-3";
    const heading = document.createElement("div");
    heading.className =
      "px-2.5 py-1.5 sat-type-label font-semibold text-[var(--sat-text-muted)] select-none";
    heading.textContent = GROUP_LABELS[group];
    const emptyEl = document.createElement("p");
    emptyEl.className =
      "px-2.5 py-1 sat-type-compact italic text-[var(--sat-text-muted)]";
    const listEl = document.createElement("div");
    listEl.className = "flex flex-col gap-0.5";
    groupEl.append(heading, emptyEl, listEl);
    nav.appendChild(groupEl);
    shells.set(group, { groupEl, emptyEl, listEl });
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

  const applyState = (activeId: string, rawQuery: string) => {
    const q = rawQuery.trim().toLowerCase();
    for (const record of records) {
      const active = record.section.id === activeId;
      record.button.update({
        className: sectionButtonClass(active),
        attributes: {
          "aria-current": active ? "true" : undefined,
          "data-section-id": record.section.id,
        },
      });
      const count = sectionHitCount(record.section, q);
      const visible = !q || count > 0;
      record.button.element.hidden = !visible;
      record.countEl.hidden = !(q && count > 0);
      record.countEl.textContent = String(count);
    }
    for (const group of GROUPS) {
      const shell = shells.get(group)!;
      const groupRecords = records.filter(
        (record) => record.section.group === group,
      );
      const visibleCount = groupRecords.filter(
        (record) => !record.button.element.hidden,
      ).length;
      shell.emptyEl.textContent = GROUP_EMPTY[group] ?? "";
      shell.emptyEl.hidden = groupRecords.length > 0;
      shell.groupEl.hidden = Boolean(q) && visibleCount === 0;
    }
  };

  const rebuild = (
    sections: readonly SettingSectionDef[],
    activeId: string,
    rawQuery: string,
  ) => {
    destroyRecords();
    for (const group of GROUPS) {
      const shell = shells.get(group)!;
      const groupSections = sections.filter((s) => s.group === group);
      for (const section of groupSections) {
        const active = section.id === activeId;
        const button = mountVanillaButton({
          type: "button",
          ariaLabel: section.label,
          className: sectionButtonClass(active),
          attributes: {
            "aria-current": active ? "true" : undefined,
            "data-section-id": section.id,
          },
          onClick: () => {
            controller.setActiveSection(section.id);
          },
        });
        const iconWrap = document.createElement("span");
        iconWrap.className =
          "flex h-4 w-4 shrink-0 items-center justify-center";
        const icon = createIconSvg(section.icon, { size: 15 });
        if (icon) iconWrap.appendChild(icon);
        const labelSpan = document.createElement("span");
        labelSpan.className = "truncate";
        labelSpan.textContent = section.label;
        const countEl = document.createElement("span");
        countEl.className =
          "ml-auto min-w-[1.25rem] rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-1.5 py-0.5 text-right tabular-nums sat-type-micro text-[var(--sat-text-muted)]";
        button.element.append(iconWrap, labelSpan, countEl);
        shell.listEl.appendChild(button.element);
        records.push({ section, button, countEl });
      }
    }
    applyState(activeId, rawQuery);
  };

  const renderEffect = effect(() => {
    const sections = controller.sections.get();
    const activeId = controller.activeSection.get();
    const rawQuery = controller.searchQuery.get();
    search.setValue(rawQuery);
    const signature = sectionSignature(sections);
    if (signature !== lastSignature) {
      lastSignature = signature;
      rebuild(sections, activeId, rawQuery);
    } else {
      applyState(activeId, rawQuery);
    }
  });
  disposables.add(() => renderEffect.dispose());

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
