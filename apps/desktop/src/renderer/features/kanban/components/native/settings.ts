/**
 * Native board settings popover over the per-mount `BoardPrefs` signals:
 * new-card position and lane width segmented controls plus hide-dates and
 * hide-tags switches. The `%% kanban:settings` codeblock stays read-only.
 */
import {
  mountVanillaPopover,
  mountVanillaSegmentedControl,
  mountVanillaSwitch,
  type VanillaPopover,
  type VanillaSegmentedControl,
  type VanillaSwitch,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type {
  BoardPrefs,
  LaneWidth,
} from "../../lib/boardPrefs";
import { appendIcon } from "./dom";

const TRIGGER_FLOATING_CLASS =
  "inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--sat-accent-fill)] text-[var(--sat-text-on-accent)] shadow-lg transition-[filter] hover:brightness-110 active:brightness-95";
const TRIGGER_DOCKED_CLASS =
  "inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--sat-text-secondary)] transition-colors hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)]";

const POPOVER_CONTENT_CLASS =
  "z-50 w-64 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-2 shadow-[var(--sat-shadow-lg)] outline-hidden";

const ROW_CLASS = "flex items-center justify-between gap-2";
const LABEL_CLASS =
  "sat-type-compact font-medium text-[var(--sat-text-secondary)]";
const SEGMENTED_ROOT_CLASS =
  "relative isolate inline-flex items-center gap-0.5 rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-0.5";
const SEGMENTED_ITEM_CLASS =
  "relative z-10 inline-flex h-6 select-none items-center justify-center gap-1 whitespace-nowrap rounded-[var(--sat-radius-sm)] bg-transparent px-2 sat-type-compact text-[var(--sat-text-secondary)] outline-hidden transition-colors hover:text-[var(--sat-text-primary)] focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)] data-[checked]:text-[var(--sat-text-primary)] data-[disabled]:opacity-50";
const SEGMENTED_INDICATOR_CLASS =
  "pointer-events-none absolute rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-4)] opacity-0 shadow-sm transition-[top,left,width,height,opacity] duration-200 data-[visible]:opacity-100 motion-reduce:transition-none";

const LANE_WIDTHS: ReadonlyArray<{ readonly label: string; readonly value: LaneWidth }> = [
  { label: "Narrow", value: 240 },
  { label: "Default", value: 280 },
  { label: "Wide", value: 320 },
];

export interface KanbanSettingsOptions {
  /** Bottom-right floating trigger instead of a plain toolbar icon. */
  readonly floating?: boolean;
}

export interface KanbanSettingsHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

function isLaneWidth(value: number): value is LaneWidth {
  return value === 240 || value === 280 || value === 320;
}

function buildRow(labelText: string, controlEl: HTMLElement): HTMLDivElement {
  const row = document.createElement("div");
  row.className = ROW_CLASS;
  const label = document.createElement("span");
  label.className = LABEL_CLASS;
  label.textContent = labelText;
  row.append(label, controlEl);
  return row;
}

function buildContent(
  content: HTMLDivElement,
  prefs: BoardPrefs,
  store: DisposableStore,
): void {
  const root = document.createElement("div");
  root.className = "flex w-full flex-col gap-2";

  const position: VanillaSegmentedControl = mountVanillaSegmentedControl({
    name: "new-card-position",
    ariaLabel: "New cards position",
    value: prefs.newCardPosition.get(),
    className: SEGMENTED_ROOT_CLASS,
    itemClassName: SEGMENTED_ITEM_CLASS,
    indicatorClassName: SEGMENTED_INDICATOR_CLASS,
    items: [
      { value: "append", text: "Bottom" },
      { value: "prepend", text: "Top" },
    ],
    onValueChange: (value) => {
      if (value === "append" || value === "prepend") {
        prefs.setNewCardPosition(value);
      }
    },
  });
  store.add(() => position.destroy());
  store.add(
    prefs.newCardPosition.subscribe((value) => {
      position.update({ value });
    }),
  );

  const width: VanillaSegmentedControl = mountVanillaSegmentedControl({
    name: "lane-width",
    ariaLabel: "Lane width",
    value: String(prefs.laneWidth.get()),
    className: SEGMENTED_ROOT_CLASS,
    itemClassName: SEGMENTED_ITEM_CLASS,
    indicatorClassName: SEGMENTED_INDICATOR_CLASS,
    items: LANE_WIDTHS.map(({ label, value }) => ({
      value: String(value),
      text: label,
    })),
    onValueChange: (value) => {
      const parsed = Number(value);
      if (isLaneWidth(parsed)) prefs.setLaneWidth(parsed);
    },
  });
  store.add(() => width.destroy());
  store.add(
    prefs.laneWidth.subscribe((value) => {
      width.update({ value: String(value) });
    }),
  );

  const datesSwitch: VanillaSwitch = mountVanillaSwitch({
    checked: prefs.hideDates.get(),
    ariaLabel: "Hide dates",
    onCheckedChange: (checked) => prefs.setHideDates(checked),
  });
  store.add(() => datesSwitch.destroy());
  store.add(
    prefs.hideDates.subscribe((hide) => {
      datesSwitch.update({ checked: hide });
    }),
  );

  const tagsSwitch: VanillaSwitch = mountVanillaSwitch({
    checked: prefs.hideTags.get(),
    ariaLabel: "Hide tags",
    onCheckedChange: (checked) => prefs.setHideTags(checked),
  });
  store.add(() => tagsSwitch.destroy());
  store.add(
    prefs.hideTags.subscribe((hide) => {
      tagsSwitch.update({ checked: hide });
    }),
  );

  root.append(
    buildRow("New cards", position.element),
    buildRow("Lane width", width.element),
    buildRow("Hide dates", datesSwitch.element),
    buildRow("Hide tags", tagsSwitch.element),
  );
  content.appendChild(root);
}

export function mountKanbanSettings(
  prefs: BoardPrefs,
  options: KanbanSettingsOptions = {},
): KanbanSettingsHandle {
  const floating = options.floating ?? false;
  let contentStore: DisposableStore | null = null;

  const popover: VanillaPopover = mountVanillaPopover({
    ariaLabel: "Board settings",
    triggerAttributes: { type: "button" },
    triggerClassName: floating
      ? TRIGGER_FLOATING_CLASS
      : TRIGGER_DOCKED_CLASS,
    side: "bottom",
    align: "end",
    className: POPOVER_CONTENT_CLASS,
    onContentChange: (content) => {
      contentStore?.dispose();
      contentStore = null;
      if (!content) return;
      const store = new DisposableStore();
      contentStore = store;
      buildContent(content, prefs, store);
    },
  });
  appendIcon(popover.trigger, "settings", {
    size: 16,
    className: "h-4 w-4",
  });

  return {
    element: popover.trigger,
    destroy() {
      contentStore?.dispose();
      contentStore = null;
      popover.destroy();
    },
  };
}
