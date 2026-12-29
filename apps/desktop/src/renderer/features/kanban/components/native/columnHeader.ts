/**
 * Native lane header: click-to-rename title with WIP count, drag grip and a
 * Delete lane menu gated by the default-lane rule.
 */
import {
  mountVanillaButton,
  mountVanillaMenu,
  mountVanillaTooltip,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaMenu,
  type VanillaMenuEntry,
  type VanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type { Lane as LaneModel } from "../../types";
import { cardCount, isDefaultLane } from "../../lib/board";
import { annotateMenuItem, appendIcon } from "./dom";
import { mountInlineEditor, type InlineEditorHandle } from "./inlineEditor";

const TITLE_BUTTON_CLASS =
  "flex h-7 w-full min-w-0 items-center justify-start rounded-xs px-1 text-left sat-type-body font-medium text-[var(--sat-text-primary)] hover:bg-transparent";
const TITLE_INPUT_CLASS =
  "h-7 min-w-0 flex-1 rounded-xs border-0 bg-transparent px-1 sat-type-body font-medium text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-0";
const MENU_BUTTON_CLASS =
  "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--sat-text-muted)] opacity-0 transition-opacity hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] group-hover:opacity-100 focus-visible:opacity-100";

export interface NativeColumnHeaderOptions {
  readonly lane: LaneModel;
  readonly laneIndex: number;
  readonly onRenameLane: (laneIndex: number, title: string) => void;
  readonly onRemoveLane: () => void;
  readonly autoEdit?: boolean;
}

export interface NativeColumnHeaderHandle {
  readonly element: HTMLDivElement;
  update(options: NativeColumnHeaderOptions): void;
  destroy(): void;
}

export function mountNativeColumnHeader(
  initial: NativeColumnHeaderOptions,
): NativeColumnHeaderHandle {
  let current = initial;
  let editing = false;
  let autoEditHandled = false;
  let editor: InlineEditorHandle | null = null;
  let laneMenu: VanillaMenu | null = null;
  const disposables = new DisposableStore();

  const header = document.createElement("div");
  header.className =
    "flex h-8 shrink-0 items-center gap-1.5 px-1.5";

  const titleSlot = document.createElement("div");
  titleSlot.className = "flex h-7 min-w-0 flex-1 items-center";

  const titleBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className: TITLE_BUTTON_CLASS,
    onClick: () => startEdit(),
  });
  const titleText = document.createElement("span");
  titleText.className = "truncate";
  titleBtn.element.appendChild(titleText);
  titleSlot.appendChild(titleBtn.element);

  const tooltip: VanillaTooltip = mountVanillaTooltip({
    triggerEl: titleBtn.element,
    text: initial.lane.title,
  });

  const countChip = document.createElement("span");
  countChip.className =
    "shrink-0 rounded-full bg-[var(--sat-wash-hover)] px-1.5 py-0.5 sat-type-label tabular-nums text-[var(--sat-text-muted)]";

  const menuBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    ariaLabel: `Lane actions for "${initial.lane.title}"`,
    className: MENU_BUTTON_CLASS,
    attributes: { "aria-haspopup": "menu" },
    onClick: () => openLaneMenu(),
  });
  appendIcon(menuBtn.element, "dots", {
    size: 14,
    className: "h-3.5 w-3.5",
  });

  header.append(titleSlot, countChip, menuBtn.element);

  const closeLaneMenu = () => {
    const menu = laneMenu;
    laneMenu = null;
    if (!menu) return;
    menu.setOpen(false);
    queueMicrotask(() => menu.destroy());
  };

  const deleteLaneConfirm = (): string =>
    `Deletes the "${current.lane.title}" lane; its ${cardCount(current.lane.entries)} card(s) move to the archive`;

  const openLaneMenu = () => {
    closeLaneMenu();
    const items: VanillaMenuEntry[] = [
      {
        value: "delete",
        label: "Delete lane",
        disabled: isDefaultLane(current.lane.title),
        destructive: true,
      },
    ];
    let menu: VanillaMenu | null = null;
    menu = mountVanillaMenu({
      open: true,
      modal: "pointer",
      triggerEl: menuBtn.element,
      side: "bottom",
      align: "end",
      items,
      onAction: (value) => {
        if (value !== "delete") return;
        closeLaneMenu();
        current.onRemoveLane();
      },
      onOpenChange: (nextOpen) => {
        if (!nextOpen && laneMenu === menu) closeLaneMenu();
      },
    });
    laneMenu = menu;
    annotateMenuItem(menu, "Delete lane", {
      "data-agent-confirm": deleteLaneConfirm(),
      "data-variant": "destructive",
    });
  };

  const exitEdit = () => {
    editing = false;
    editor?.destroy();
    if (editor?.element.parentNode) editor.element.remove();
    editor = null;
    titleBtn.element.hidden = false;
    menuBtn.element.hidden = false;
  };

  const startEdit = () => {
    if (editing) return;
    closeLaneMenu();
    const sourceTitle = current.lane.title;
    editing = true;
    titleBtn.element.hidden = true;
    menuBtn.element.hidden = true;
    editor = mountInlineEditor({
      initialValue: sourceTitle,
      inputLabel: `Rename lane "${sourceTitle}"`,
      submitLabel: `Confirm rename of lane "${sourceTitle}"`,
      inputClassName: TITLE_INPUT_CLASS,
      formClassName: "flex h-7 min-w-0 flex-1",
      onCommit: (raw) => {
        const title = raw.trim();
        exitEdit();
        if (title && title !== sourceTitle) {
          current.onRenameLane(current.laneIndex, title);
        }
      },
      onCancel: () => exitEdit(),
    });
    titleSlot.appendChild(editor.element);
    editor.focus();
  };

  const countText = (lane: LaneModel): string => {
    const count = cardCount(lane.entries);
    return lane.wip_limit != null ? `${count}/${lane.wip_limit}` : String(count);
  };

  const apply = (options: NativeColumnHeaderOptions) => {
    current = options;
    titleText.textContent = options.lane.title;
    tooltip.update({ text: options.lane.title });
    const count = cardCount(options.lane.entries);
    const overWip =
      options.lane.wip_limit != null &&
      options.lane.wip_limit > 0 &&
      count > options.lane.wip_limit;
    countChip.textContent = countText(options.lane);
    countChip.className = overWip
      ? "shrink-0 rounded-full bg-[var(--sat-state-warning)]/15 px-1.5 py-0.5 sat-type-label tabular-nums text-[var(--sat-state-warning)]"
      : "shrink-0 rounded-full bg-[var(--sat-wash-hover)] px-1.5 py-0.5 sat-type-label tabular-nums text-[var(--sat-text-muted)]";
    menuBtn.update({
      ariaLabel: `Lane actions for "${options.lane.title}"`,
    });
    if (options.autoEdit && !autoEditHandled) {
      autoEditHandled = true;
      startEdit();
    }
  };

  apply(initial);

  return {
    element: header,
    update(next) {
      apply(next);
    },
    destroy() {
      closeLaneMenu();
      editor?.destroy();
      editor = null;
      tooltip.destroy();
      titleBtn.destroy();
      menuBtn.destroy();
      disposables.dispose();
      header.remove();
    },
  };
}
