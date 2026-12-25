/**
 * Native row handles for the virtualized Tags tree (ADR-0151).
 * Keeps one stable row element per virtual key so collapse/sort updates
 * mutate attributes and children in place (preserving focus and references
 * held by keyboard/agent automation).
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  type VanillaControl,
  type VanillaInputOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type {
  TagItemRow,
  TagRow,
  TagSectionRow,
} from "../lib/tagRowsModel";
import type { TagRecord } from "../types";

const INDENT_PX = 12;

export interface TagTreeRowState {
  readonly records: Record<string, TagRecord>;
  readonly renamingTag: string | null;
  readonly renameValue: string;
}

export interface TagTreeRowCallbacks {
  onToggleCollapse(full: string): void;
  onToggleSection(id: string): void;
  onRenameValueChange(value: string): void;
  onRenameCommit(): void;
  onRenameCancel(): void;
  onBrowse(full: string, includeDescendants: boolean): void;
  onTogglePinned(full: string): void;
}

export interface TagTreeRowHandle {
  readonly element: HTMLDivElement;
  update(row: TagRow, state: TagTreeRowState): void;
  destroy(): void;
}

function icon(
  name: string,
  size: number,
  stroke = 1.5,
  className?: string,
): SVGSVGElement | null {
  return createIconSvg(name, { size, stroke, className });
}

export function createTagTreeRowHandle(
  callbacks: TagTreeRowCallbacks,
): TagTreeRowHandle {
  const element = document.createElement("div");
  element.className = "absolute left-0 top-0 w-full";
  let store = new DisposableStore();
  let disposed = false;
  let mode: "none" | "section" | "tag" | "rename" = "none";
  let itemEl: HTMLDivElement | null = null;
  let currentRow: TagItemRow | null = null;
  let currentState: TagTreeRowState | null = null;

  const renderSection = (row: TagSectionRow): void => {
    const wrap = document.createElement("div");
    wrap.className = `flex h-full w-full items-center gap-1 px-1.5${
      row.id !== "pinned" ? " pt-2" : ""
    }`;
    const label = document.createElement("span");
    label.className =
      "sat-type-label font-medium text-[var(--sat-text-faint)]";
    label.textContent = row.label;
    wrap.appendChild(label);
    if (row.foldable) {
      const collapsed = row.collapsed === true;
      const button = mountVanillaButton({
        type: "button",
        ariaLabel: collapsed
          ? "Expand pinned tags"
          : "Collapse pinned tags",
        attributes: { "aria-expanded": String(!collapsed) },
        className:
          "inline-flex size-4 cursor-pointer items-center justify-center rounded p-0 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
        onClick: () => {
          if (!disposed) callbacks.onToggleSection(row.id);
        },
      });
      const chevron = icon(
        "chevron-right",
        11,
        1.5,
        `transition-transform duration-100${!collapsed ? " rotate-90" : ""}`,
      );
      if (chevron) button.element.appendChild(chevron);
      store.add(() => button.destroy());
      wrap.appendChild(button.element);
    }
    element.appendChild(wrap);
  };

  const ensureTagItem = (): HTMLDivElement => {
    if (itemEl) return itemEl;
    const item = document.createElement("div");
    item.className =
      "group flex h-[24px] my-[1px] w-full cursor-pointer items-center rounded-[var(--sat-radius-md)] px-1.5 text-left select-none outline-hidden transform-gpu transition-colors duration-75 hover:bg-[var(--sat-surface-3)] focus-visible:bg-[var(--sat-surface-3)]";
    item.setAttribute("role", "treeitem");
    item.tabIndex = 0;
    const browse = (): void => {
      const row = currentRow;
      if (!row || disposed) return;
      callbacks.onBrowse(row.node.full, row.includeDescendants);
    };
    const activate = (): void => {
      const row = currentRow;
      if (!row || disposed) return;
      if (row.collapsible) callbacks.onToggleCollapse(row.node.full);
      else browse();
    };
    item.addEventListener("click", activate);
    item.addEventListener("keydown", (event) => {
      const row = currentRow;
      if (!row || disposed) return;
      const key = (event as KeyboardEvent).key;
      if (key === "Enter" || key === " ") {
        event.preventDefault();
        if (
          row.collapsible &&
          ((event as KeyboardEvent).metaKey ||
            (event as KeyboardEvent).ctrlKey)
        ) {
          browse();
        } else {
          activate();
        }
      }
      if (key === "ArrowRight" && row.collapsible && row.collapsed) {
        callbacks.onToggleCollapse(row.node.full);
      }
      if (key === "ArrowLeft" && row.collapsible && !row.collapsed) {
        callbacks.onToggleCollapse(row.node.full);
      }
    });
    itemEl = item;
    return item;
  };

  const renderTag = (row: TagItemRow, state: TagTreeRowState): void => {
    const item = ensureTagItem();
    if (element.firstChild !== item) element.replaceChildren(item);
    item.replaceChildren();
    const { node, depth, collapsible, pinned } = row;
    const isCollapsed = row.collapsed;
    const color = state.records[node.full]?.color ?? undefined;
    const isNamespace = (node.entry?.count ?? 0) === 0;

    item.setAttribute("data-tag-key", node.full);
    if (pinned) item.setAttribute("data-pinned", "");
    else item.removeAttribute("data-pinned");
    if (collapsible) item.setAttribute("aria-expanded", String(!isCollapsed));
    else item.removeAttribute("aria-expanded");

    const indent = document.createElement("div");
    indent.className = "relative flex h-full shrink-0";
    indent.style.width = `${(pinned ? 0 : depth * INDENT_PX) + 4}px`;
    if (!pinned) {
      for (let index = 0; index < depth; index += 1) {
        const guide = document.createElement("div");
        guide.className =
          "absolute top-0 bottom-0 w-px bg-[var(--sat-layout-border)] opacity-40";
        guide.style.left = `${index * INDENT_PX + 4 + INDENT_PX / 2}px`;
        indent.appendChild(guide);
      }
    }
    item.appendChild(indent);

    const slot = document.createElement("span");
    slot.className = "flex size-5 shrink-0 items-center justify-center";
    if (color) slot.style.color = color;
    if (collapsible) {
      const toggle = mountVanillaButton({
        type: "button",
        ariaLabel: isCollapsed
          ? `Expand ${node.full}`
          : `Collapse ${node.full}`,
        className:
          "inline-flex size-5 cursor-pointer items-center justify-center rounded p-0 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)]",
        onClick: (event) => {
          event?.stopPropagation();
          if (!disposed) callbacks.onToggleCollapse(node.full);
        },
      });
      const chevron = icon(
        "chevron-right",
        12,
        1.5,
        `transition-transform duration-100${!isCollapsed ? " rotate-90" : ""}`,
      );
      if (chevron) toggle.element.appendChild(chevron);
      store.add(() => toggle.destroy());
      slot.appendChild(toggle.element);
    } else {
      const hash = icon(
        "hash",
        12,
        2,
        color ? undefined : "text-[var(--sat-text-muted)]",
      );
      if (hash) slot.appendChild(hash);
    }
    item.appendChild(slot);

    const name = document.createElement("span");
    name.className = `ml-0.5 min-w-0 flex-1 truncate sat-type-body ${
      collapsible && !pinned
        ? "text-[var(--sat-text-secondary)] group-hover:text-[var(--sat-text-primary)]"
        : "text-[var(--sat-text-primary)]"
    }`;
    if (color) name.style.color = color;
    name.textContent = pinned ? node.full : node.leaf;
    item.appendChild(name);

    if (collapsible) {
      const browseButton = mountVanillaButton({
        type: "button",
        ariaLabel: `Browse notes tagged ${node.full}`,
        className:
          "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded p-0 text-[var(--sat-text-muted)] opacity-0 transition-opacity duration-75 hover:bg-transparent hover:text-[var(--sat-text-primary)] focus-visible:opacity-100 group-hover:opacity-100",
        onClick: (event) => {
          event?.stopPropagation();
          if (!disposed) callbacks.onBrowse(node.full, row.includeDescendants);
        },
      });
      const browseIcon = icon("list-search", 12, 1.75);
      if (browseIcon) browseButton.element.appendChild(browseIcon);
      store.add(() => browseButton.destroy());
      item.appendChild(browseButton.element);
    }

    const pinButton = mountVanillaButton({
      type: "button",
      ariaLabel: pinned ? `Unpin tag ${node.full}` : `Pin tag ${node.full}`,
      className:
        "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded p-0 text-[var(--sat-text-muted)] opacity-0 transition-opacity duration-75 hover:bg-transparent hover:text-[var(--sat-text-primary)] focus-visible:opacity-100 group-hover:opacity-100",
      onClick: (event) => {
        event?.stopPropagation();
        if (!disposed) callbacks.onTogglePinned(node.full);
      },
    });
    const pinIcon = icon("pin", 11, 1.75);
    if (pinIcon) pinButton.element.appendChild(pinIcon);
    store.add(() => pinButton.destroy());
    item.appendChild(pinButton.element);

    const count = document.createElement("span");
    count.className = `shrink-0 pl-1.5 sat-type-micro tabular-nums ${
      isNamespace
        ? "text-[var(--sat-text-faint)]"
        : "text-[var(--sat-text-muted)]"
    }`;
    count.textContent = String(node.count);
    item.appendChild(count);
  };

  const renderRename = (
    row: TagItemRow,
    state: TagTreeRowState,
  ): void => {
    const wrap = document.createElement("div");
    wrap.className = "flex h-full w-full items-center";
    const input: VanillaControl<VanillaInputOptions> = mountVanillaInput({
      type: "text",
      value: state.renameValue,
      ariaLabel: "Rename tag",
      className:
        "h-6 w-full sat-type-compact px-1.5 py-0 bg-transparent border-0 ring-0 outline-hidden shadow-none focus-visible:ring-0",
      onValueChange: (value) => callbacks.onRenameValueChange(value),
    });
    const inputEl = input.element as HTMLInputElement;
    inputEl.addEventListener("input", () => {
      callbacks.onRenameValueChange(inputEl.value);
    });
    inputEl.addEventListener("change", () => {
      callbacks.onRenameValueChange(inputEl.value);
    });
    inputEl.addEventListener("keydown", (event) => {
      if (disposed) return;
      const key = (event as KeyboardEvent).key;
      if (key === "Enter") {
        event.preventDefault();
        callbacks.onRenameCommit();
      } else if (key === "Escape") {
        event.preventDefault();
        callbacks.onRenameCancel();
      }
    });
    inputEl.addEventListener("blur", () => {
      if (
        !disposed &&
        currentRow?.node.full === row.node.full &&
        currentState?.renamingTag === row.node.full
      ) {
        callbacks.onRenameCancel();
      }
    });
    store.add(() => input.destroy());
    wrap.appendChild(inputEl);
    element.replaceChildren(wrap);
  };

  return {
    element,
    update(row, state) {
      if (disposed) return;
      currentRow = row.kind === "tag" ? row : null;
      currentState = state;
      store.dispose();
      store = new DisposableStore();
      if (row.kind === "section") {
        mode = "section";
        itemEl = null;
        element.replaceChildren();
        renderSection(row);
        return;
      }
      if (state.renamingTag === row.node.full) {
        mode = "rename";
        itemEl = null;
        element.replaceChildren();
        renderRename(row, state);
        return;
      }
      if (mode !== "tag") {
        itemEl = null;
        mode = "tag";
        element.replaceChildren();
      }
      renderTag(row, state);
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      store.dispose();
      element.remove();
    },
  };
}
