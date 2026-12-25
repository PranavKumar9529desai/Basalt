/**
 * Native kanban card row: status checkbox, inline title editor, lifted card
 * menu trigger, classic metadata chips and drag visuals.
 */
import {
  mountVanillaButton,
  mountVanillaCheckbox,
  type VanillaButtonOptions,
  type VanillaCheckbox,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type { Card as CardModel } from "../../types";
import { displayTitle } from "../../lib/board";
import { appendIcon, cx } from "./dom";
import { mountInlineEditor, type InlineEditorHandle } from "./inlineEditor";

const CARD_TITLE_BUTTON_CLASS =
  "flex h-auto min-w-0 w-full items-start justify-start whitespace-normal break-words rounded-xs px-1 py-0 text-left sat-type-body font-normal leading-snug text-[var(--sat-text-primary)] hover:bg-transparent";
const CARD_MENU_BUTTON_CLASS =
  "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-xs text-[var(--sat-text-primary)] opacity-0 transition-opacity hover:bg-[var(--sat-surface-3)] group-hover/card:opacity-100 focus-visible:opacity-100";
const CARD_RENAME_INPUT_CLASS =
  "min-w-0 flex-1 rounded-xs border-0 bg-transparent px-1 py-0 sat-type-body text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-0";

export interface NativeCardOptions {
  readonly id: string;
  readonly card: CardModel;
  readonly onToggle: () => void;
  readonly onRename: (title: string) => void;
  readonly hideDates?: boolean;
  readonly hideTags?: boolean;
  readonly onOpenMenu?: (anchor: HTMLElement) => void;
  readonly onDragPointerDown?: (event: PointerEvent) => void;
  readonly isDragging?: boolean;
  readonly isOver?: boolean;
}

export interface NativeCardHandle {
  readonly element: HTMLDivElement;
  update(options: NativeCardOptions): void;
  destroy(): void;
}

export function mountNativeCard(
  initial: NativeCardOptions,
): NativeCardHandle {
  let current = initial;
  let editing = false;
  let editor: InlineEditorHandle | null = null;
  let chipsKey = "";
  const disposables = new DisposableStore();

  const root = document.createElement("div");
  const topRow = document.createElement("div");
  topRow.className = "flex items-start gap-2";

  const checkbox: VanillaCheckbox = mountVanillaCheckbox({
    checked: false,
    ariaLabel: "Mark complete",
    onCheckedChange: () => current.onToggle(),
  });

  const titleSlot = document.createElement("div");
  titleSlot.className = "min-w-0 flex-1";

  const titleBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className: CARD_TITLE_BUTTON_CLASS,
    onClick: () => startEdit(),
  });
  const titleSpan = document.createElement("span");
  titleSpan.className = "min-w-0 break-words";
  const lineCount = document.createElement("span");
  lineCount.className =
    "ml-1 sat-type-label text-[var(--sat-text-secondary)]";
  titleBtn.element.append(titleSpan, lineCount);
  titleSlot.appendChild(titleBtn.element);

  const menuWrap = document.createElement("div");
  disposables.addEventListener(menuWrap, "pointerdown", (event) =>
    event.stopPropagation(),
  );
  const menuBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    ariaLabel: "Card actions",
    className: CARD_MENU_BUTTON_CLASS,
    attributes: { "aria-haspopup": "menu" },
    onClick: () => current.onOpenMenu?.(menuBtn.element),
  });
  appendIcon(menuBtn.element, "dots", {
    size: 14,
    className: "h-3.5 w-3.5",
  });
  menuWrap.appendChild(menuBtn.element);

  topRow.append(checkbox.element, titleSlot, menuWrap);

  const chipsEl = document.createElement("div");
  chipsEl.className =
    "mt-1.5 flex flex-wrap items-center gap-1 pl-6";

  root.append(topRow, chipsEl);

  disposables.addEventListener(root, "pointerdown", (event) => {
    current.onDragPointerDown?.(event as PointerEvent);
  });

  const exitEdit = () => {
    editing = false;
    editor?.destroy();
    if (editor?.element.parentNode) editor.element.remove();
    editor = null;
    titleBtn.element.hidden = false;
    menuWrap.hidden = !current.onOpenMenu;
  };

  const startEdit = () => {
    if (editing) return;
    const sourceTitle = displayTitle(current.card);
    editing = true;
    menuWrap.hidden = true;
    titleBtn.element.hidden = true;
    editor = mountInlineEditor({
      initialValue: sourceTitle,
      inputLabel: `Rename card "${sourceTitle}"`,
      submitLabel: `Confirm rename of card "${sourceTitle}"`,
      inputClassName: CARD_RENAME_INPUT_CLASS,
      onCommit: (raw) => {
        const title = raw.trim();
        exitEdit();
        if (title && title !== sourceTitle) current.onRename(title);
      },
      onCancel: () => exitEdit(),
    });
    titleSlot.appendChild(editor.element);
    editor.focus();
  };

  const syncChips = (options: NativeCardOptions) => {
    const { card, hideDates = false, hideTags = false } = options;
    const key = [
      hideDates,
      hideTags,
      card.metadata.date ?? "",
      card.metadata.time ?? "",
      card.metadata.tags.join(","),
    ].join("|");
    chipsEl.hidden =
      (hideDates || (!card.metadata.date && !card.metadata.time)) &&
      (hideTags || card.metadata.tags.length === 0);
    if (key === chipsKey) return;
    chipsKey = key;
    chipsEl.replaceChildren();
    if (chipsEl.hidden) return;
    if (!hideDates && card.metadata.date) {
      const date = document.createElement("span");
      date.className =
        "rounded bg-[var(--sat-surface-2)] px-1 py-px sat-type-label text-[var(--sat-text-secondary)]";
      date.textContent = card.metadata.date;
      chipsEl.appendChild(date);
    }
    if (!hideDates && card.metadata.time) {
      const time = document.createElement("span");
      time.className =
        "rounded bg-[var(--sat-surface-2)] px-1 py-px sat-type-label text-[var(--sat-text-secondary)]";
      time.textContent = card.metadata.time;
      chipsEl.appendChild(time);
    }
    if (!hideTags) {
      for (const tag of card.metadata.tags) {
        const tagEl = document.createElement("span");
        tagEl.className =
          "rounded bg-[var(--sat-accent-fill)]/10 px-1 py-px sat-type-label text-[var(--sat-accent-primary)]";
        tagEl.textContent = `#${tag}`;
        chipsEl.appendChild(tagEl);
      }
    }
  };

  const apply = (options: NativeCardOptions) => {
    current = options;
    const { card } = options;
    const done = card.check_char !== " ";
    const cardTitle = displayTitle(card);
    root.setAttribute("data-kanban-card-id", options.id);
    root.className = cx(
      "group/card cursor-grab rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2.5 py-2 shadow-sm transition-[border-color,box-shadow,opacity] hover:border-[var(--sat-accent-fill)] hover:shadow-md active:cursor-grabbing",
      done && "bg-[var(--sat-surface-2)]",
      options.isDragging && "opacity-40 saturate-50",
      options.isOver && "ring-2 ring-inset ring-[var(--sat-accent-fill)]",
    );
    checkbox.update({
      checked: done,
      ariaLabel: `${done ? "Mark incomplete" : "Mark complete"} "${cardTitle}"`,
    });
    titleSpan.className = cx(
      "min-w-0 break-words",
      done && "line-through text-[var(--sat-text-secondary)]",
    );
    titleSpan.textContent = cardTitle;
    lineCount.textContent = card.lines.length > 0 ? `+${card.lines.length}` : "";
    lineCount.hidden = card.lines.length === 0;
    menuBtn.update({
      ariaLabel: cardTitle ? `Card actions for "${cardTitle}"` : "Card actions",
    });
    menuWrap.hidden = !options.onOpenMenu || editing;
    syncChips(options);
  };

  apply(initial);

  return {
    element: root,
    update(next) {
      apply(next);
    },
    destroy() {
      editor?.destroy();
      editor = null;
      checkbox.destroy();
      titleBtn.destroy();
      menuBtn.destroy();
      disposables.dispose();
      root.remove();
    },
  };
}
