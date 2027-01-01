/**
 * Pure row DOM builder and inline edit input for `FileExplorerTree` (ADR-0151).
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaInput,
  type VanillaControl,
  type VanillaInputOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  isCalendarPath,
  isCanvasPath,
  isDrawingPath,
  isKanbanPath,
  isMarkdownPath,
  stemOf,
} from "@workspace/utils/pure";
import type { ViewRegistryService } from "@workspace/app-api";
import type { FlatTreeNode } from "../../features/vault/types";

/** Pixels of indentation per depth level (matches Obsidian). */
export const INDENT_PX = 12;

/** Fixed row height matching the virtualizer estimateSize. */
export const TREE_ROW_HEIGHT = 26;

export interface TreeGhostNode {
  readonly id: string;
  readonly name: string;
  readonly isFolder: boolean;
  readonly depth: number;
  readonly parentPath?: string;
  readonly parentRelPath?: string;
  readonly isEditing?: boolean;
}

export type LeafIconViews = Pick<
  ViewRegistryService,
  "getIconForPath" | "viewTypeForPath"
>;

export function resolveLeafIcon(
  views: LeafIconViews | undefined,
  isFolder: boolean,
  path: string,
  leafKind: string | undefined,
): { glyph: string; accent: boolean } {
  if (isFolder) return { glyph: "folder", accent: false };
  const glyph = views?.getIconForPath(path, leafKind) ?? "file-text";
  const viewType =
    leafKind && leafKind !== "markdown"
      ? leafKind
      : views?.viewTypeForPath(path);
  return {
    glyph,
    accent: Boolean(viewType && viewType !== "markdown" && viewType !== "asset"),
  };
}

export type LeafDisplayKind =
  | "folder"
  | "drawing"
  | "canvas"
  | "kanban"
  | "calendar"
  | "markdown";

export interface RowEntry {
  kind: "tree" | "ghost";
  key: string;
  treeRow: number;
  depth: number;
  name: string;
  path: string;
  isFolder: boolean;
  leafKind: LeafDisplayKind;
  glyph: string;
  accent: boolean;
  ghost?: TreeGhostNode;
}

export interface MountedRow {
  readonly key: string;
  readonly wrapper: HTMLDivElement;
  readonly row: HTMLDivElement;
  readonly indentWrap: HTMLDivElement;
  readonly chevronSlot: HTMLSpanElement;
  readonly iconSlot: HTMLSpanElement;
  labelEl: HTMLSpanElement | null;
  chevronBtn: HTMLButtonElement | null;
  chevronSvg: SVGSVGElement | null;
  inputControl: VanillaControl<VanillaInputOptions> | null;
  inputForm: HTMLFormElement | null;
  inputCleanup: (() => void) | null;
  renderedDepth: number;
  renderedIconKey: string | null;
  renderedEditing: boolean;
  renderedEditingKey: string;
  entry: RowEntry;
  committed: boolean;
}

export interface RowEventHandlers {
  nodeForEntry: (entry: RowEntry) => FlatTreeNode;
  onSelect: (node: FlatTreeNode, event: MouseEvent | KeyboardEvent) => void;
  onToggleExpand: (node: FlatTreeNode, event: MouseEvent | KeyboardEvent) => void;
  onAuxClick?: (node: FlatTreeNode, event: MouseEvent) => void;
  onContextMenu?: (node: FlatTreeNode, event: MouseEvent) => void;
  onDragStart?: (node: FlatTreeNode, event: PointerEvent) => void;
  onCommitEdit?: (node: TreeGhostNode, newName: string) => void;
  onCancelEdit?: (node: TreeGhostNode) => void;
  onCommitRename?: (node: TreeGhostNode, newName: string) => void;
  onCancelRename?: (node: TreeGhostNode) => void;
  isDestroyed: () => boolean;
}

export const ROW_BASE_CLASS =
  "group flex h-[24px] my-[1px] items-center w-full text-left sat-type-body cursor-pointer select-none outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--sat-accent-primary)] transform-gpu transition-colors duration-75 rounded-[6px] px-1.5";
export const ROW_SELECTED_CLASS =
  "bg-[var(--sat-wash-accent)] text-[var(--sat-text-primary)] font-normal";
export const ROW_IDLE_CLASS =
  "font-normal text-[var(--sat-text-muted)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)]";
export const ROW_EDITING_CLASS = "bg-[var(--sat-surface-2)] font-normal";
export const LABEL_CLASS = "truncate leading-6 antialiased";
const INLINE_INPUT_CLASS =
  "flex-1 min-w-0 h-[18px] px-1 sat-type-body leading-4 bg-transparent border-0 rounded-xs text-[var(--sat-text-primary)] outline-hidden focus:outline-hidden focus-visible:ring-0 shadow-none placeholder:text-[var(--sat-text-muted)]";

export function leafDisplayKind(
  isFolder: boolean,
  leafKind: string | undefined,
  name: string,
): LeafDisplayKind {
  if (isFolder) return "folder";
  if (leafKind === "drawing" || isDrawingPath(name)) return "drawing";
  if (leafKind === "canvas" || isCanvasPath(name)) return "canvas";
  if (leafKind === "kanban" || isKanbanPath(name)) return "kanban";
  if (leafKind === "calendar" || isCalendarPath(name)) return "calendar";
  return "markdown";
}

export function displayLabelFor(
  name: string,
  isFolder: boolean,
  leafKind: LeafDisplayKind,
): string {
  if (isFolder) return name;
  if (
    leafKind === "drawing" ||
    leafKind === "canvas" ||
    leafKind === "kanban" ||
    leafKind === "calendar" ||
    isMarkdownPath(name)
  ) {
    return stemOf(name);
  }
  return name;
}

export function createRowIcon(
  glyph: string,
  accent: boolean,
): SVGSVGElement | null {
  if (glyph === "folder") {
    return createIconSvg(glyph, {
      size: 14,
      stroke: 1.2,
      className: "shrink-0 text-[var(--sat-text-muted)]",
    });
  }
  if (!accent && glyph === "file-text") {
    return createIconSvg(glyph, {
      size: 13,
      stroke: 1,
      className: "shrink-0 text-[var(--sat-text-muted)]",
    });
  }
  return createIconSvg(glyph, {
    size: 14,
    stroke: accent ? 2 : 1.2,
    className: accent
      ? "shrink-0 text-[var(--sat-accent-primary)]"
      : "shrink-0 text-[var(--sat-text-muted)]",
  });
}

export function buildEmptyTreeState(): HTMLDivElement {
  const wrap = document.createElement("div");
  wrap.className =
    "flex flex-col items-center justify-center gap-3 py-12 px-4 h-full";
  wrap.setAttribute("data-file-tree-empty", "");
  const icon = createIconSvg("folder", {
    size: 32,
    stroke: 1.5,
    className: "text-[var(--sat-text-muted)]",
  });
  if (icon) wrap.appendChild(icon);
  const msg = document.createElement("p");
  msg.className =
    "sat-type-compact text-[var(--sat-text-muted)] text-center leading-relaxed";
  const line1 = document.createTextNode("No markdown files found.");
  const br = document.createElement("br");
  const line2 = document.createTextNode("Create a ");
  const code = document.createElement("code");
  code.className = "text-[var(--sat-text-muted)]";
  code.textContent = ".md";
  const line3 = document.createTextNode(" file in your vault folder.");
  msg.append(line1, br, line2, code, line3);
  wrap.appendChild(msg);
  return wrap;
}

export function destroyRowInlineInput(record: MountedRow): void {
  record.inputCleanup?.();
  record.inputCleanup = null;
  record.inputControl?.destroy();
  record.inputControl = null;
  record.inputForm?.remove();
  record.inputForm = null;
  record.renderedEditing = false;
  record.renderedEditingKey = "";
}

export function teardownMountedRow(record: MountedRow): void {
  destroyRowInlineInput(record);
  record.wrapper.remove();
}

export function updateRowIndentGuides(record: MountedRow, depth: number): void {
  if (record.renderedDepth === depth) return;
  record.renderedDepth = depth;
  const paddingLeft = depth * INDENT_PX + 12;
  record.indentWrap.style.width = `${paddingLeft}px`;
  record.indentWrap.replaceChildren();
  for (let i = 0; i < depth; i += 1) {
    const guide = document.createElement("div");
    guide.className =
      "absolute top-0 bottom-0 w-px bg-[var(--sat-layout-border)] opacity-30";
    guide.style.left = `${i * INDENT_PX + 4 + INDENT_PX / 2}px`;
    record.indentWrap.appendChild(guide);
  }
}

export function updateRowChevron(
  record: MountedRow,
  isFolder: boolean,
  isOpen: boolean,
  displayName: string,
  handlers: RowEventHandlers,
): void {
  if (!isFolder) {
    if (record.chevronBtn) {
      record.chevronBtn.remove();
      record.chevronBtn = null;
      record.chevronSvg = null;
    }
    return;
  }
  if (!record.chevronBtn) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.tabIndex = -1;
    btn.setAttribute("data-folder-chevron", "");
    btn.className =
      "flex h-4 w-4 items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]";
    const svg = createIconSvg("chevron-right", { size: 12, stroke: 1.5 });
    if (svg) btn.appendChild(svg);
    btn.addEventListener("click", (event) => {
      if (record.renderedEditing) return;
      event.stopPropagation();
      handlers.onToggleExpand(handlers.nodeForEntry(record.entry), event);
    });
    record.chevronBtn = btn;
    record.chevronSvg = svg;
    record.chevronSlot.replaceChildren(btn);
  }
  record.chevronBtn.setAttribute(
    "aria-label",
    isOpen ? `Collapse ${displayName}` : `Expand ${displayName}`,
  );
  if (record.chevronSvg) {
    record.chevronSvg.setAttribute(
      "class",
      isOpen
        ? "transition-transform duration-100 ease-[ease-in-out] rotate-90"
        : "transition-transform duration-100 ease-[ease-in-out]",
    );
  }
}

export function mountRowInlineInput(
  record: MountedRow,
  editTarget: TreeGhostNode,
  initialValue: string,
  isRename: boolean,
  handlers: RowEventHandlers,
): void {
  const editingKey = `${isRename ? "rename" : "create"}:${editTarget.id}:${initialValue}`;
  if (record.renderedEditing && record.renderedEditingKey === editingKey) {
    return;
  }
  destroyRowInlineInput(record);
  record.labelEl?.remove();
  record.labelEl = null;
  record.committed = false;

  const form = document.createElement("form");
  form.className = "flex flex-1 min-w-0";

  const commitValue = (raw: string) => {
    if (record.committed || handlers.isDestroyed()) return;
    record.committed = true;
    const trimmed = raw.trim();
    if (trimmed) {
      if (isRename) handlers.onCommitRename?.(editTarget, trimmed);
      else handlers.onCommitEdit?.(editTarget, trimmed);
    } else if (isRename) {
      handlers.onCancelRename?.(editTarget);
    } else {
      handlers.onCancelEdit?.(editTarget);
    }
  };

  const cancelEdit = () => {
    if (record.committed || handlers.isDestroyed()) return;
    record.committed = true;
    if (isRename) handlers.onCancelRename?.(editTarget);
    else handlers.onCancelEdit?.(editTarget);
  };

  const inputControl = mountVanillaInput({
    defaultValue: initialValue,
    className: INLINE_INPUT_CLASS,
    ariaLabel: isRename
      ? `Rename "${initialValue}"`
      : editTarget.isFolder
        ? "New folder name"
        : "New note name",
    attributes: {
      placeholder: editTarget.isFolder ? "Folder name" : "Note title",
    },
  });
  const inputEl = inputControl.element as HTMLInputElement;
  inputEl.value = initialValue;

  const onSubmit = (event: Event) => {
    event.preventDefault();
    commitValue(inputEl.value);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      cancelEdit();
    } else if (event.key === "Enter") {
      event.preventDefault();
      commitValue(inputEl.value);
    }
    event.stopPropagation();
  };
  const onBlur = () => commitValue(inputEl.value);
  const onClick = (event: Event) => event.stopPropagation();

  form.addEventListener("submit", onSubmit);
  inputEl.addEventListener("keydown", onKeyDown);
  inputEl.addEventListener("blur", onBlur);
  inputEl.addEventListener("click", onClick);

  form.appendChild(inputEl);
  record.row.appendChild(form);
  record.inputForm = form;
  record.inputControl = inputControl;
  record.inputCleanup = () => {
    form.removeEventListener("submit", onSubmit);
    inputEl.removeEventListener("keydown", onKeyDown);
    inputEl.removeEventListener("blur", onBlur);
    inputEl.removeEventListener("click", onClick);
  };
  record.renderedEditing = true;
  record.renderedEditingKey = editingKey;

  queueMicrotask(() => {
    if (handlers.isDestroyed() || record.inputControl !== inputControl) return;
    inputEl.focus();
    inputEl.select();
  });
}

export function createMountedRow(
  entry: RowEntry,
  handlers: RowEventHandlers,
): MountedRow {
  const wrapper = document.createElement("div");
  wrapper.style.position = "absolute";
  wrapper.style.top = "0";
  wrapper.style.left = "0";
  wrapper.style.width = "100%";
  wrapper.style.height = `${TREE_ROW_HEIGHT}px`;
  wrapper.className = "px-2";

  const row = document.createElement("div");
  row.setAttribute("role", "treeitem");

  const indentWrap = document.createElement("div");
  indentWrap.className = "relative flex h-full shrink-0";

  const chevronSlot = document.createElement("span");
  chevronSlot.className = "w-4 flex items-center justify-center shrink-0";

  const iconSlot = document.createElement("span");
  iconSlot.className = "mr-1.5 flex items-center shrink-0";

  row.append(indentWrap, chevronSlot, iconSlot);
  wrapper.appendChild(row);

  const record: MountedRow = {
    key: entry.key,
    wrapper,
    row,
    indentWrap,
    chevronSlot,
    iconSlot,
    labelEl: null,
    chevronBtn: null,
    chevronSvg: null,
    inputControl: null,
    inputForm: null,
    inputCleanup: null,
    renderedDepth: -1,
    renderedIconKey: null,
    renderedEditing: false,
    renderedEditingKey: "",
    entry,
    committed: false,
  };

  row.addEventListener("click", (event) => {
    if (record.renderedEditing) return;
    event.stopPropagation();
    handlers.onSelect(handlers.nodeForEntry(record.entry), event);
  });
  row.addEventListener("auxclick", (event) => {
    if (event.button !== 1 || record.renderedEditing) return;
    event.preventDefault();
    event.stopPropagation();
    handlers.onAuxClick?.(handlers.nodeForEntry(record.entry), event);
  });
  row.addEventListener("contextmenu", (event) => {
    if (record.renderedEditing || !handlers.onContextMenu) return;
    event.preventDefault();
    event.stopPropagation();
    handlers.onContextMenu(handlers.nodeForEntry(record.entry), event);
  });
  row.addEventListener("pointerdown", (event) => {
    if (record.renderedEditing || record.entry.isFolder) return;
    if (event.button !== 0) return;
    handlers.onDragStart?.(handlers.nodeForEntry(record.entry), event);
  });
  return record;
}
