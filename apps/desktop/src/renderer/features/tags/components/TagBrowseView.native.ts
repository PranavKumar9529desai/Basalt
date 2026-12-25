/**
 * Native tag scope browse view (ADR-0151): breadcrumb header plus a
 * virtualized list of the notes behind one tag (or Untagged). No React.
 */
import { dirname, stemOf } from "@workspace/ui";
import { createIconSvg } from "@workspace/icons";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import {
  bindVirtualList,
  type VirtualListHandle,
} from "@workspace/ui/lib/dom-signals-virtual";
import { DisposableStore } from "@workspace/utils/pure";

export interface TagBrowseViewProps {
  /** Open tag key; `null` is the untagged scope. */
  tag: string | null;
  notes: string[];
  onBack: () => void;
  onOpenScope(tag: string): void;
  onOpen(path: string): void;
}

export interface TagBrowseViewHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

export function mountTagBrowseView(
  containerEl: HTMLElement,
  props: TagBrowseViewProps,
): TagBrowseViewHandle {
  let disposed = false;
  let virtualList: VirtualListHandle | null = null;
  const disposables = new DisposableStore();

  const root = document.createElement("div");
  root.className =
    "flex flex-col h-full bg-[var(--sat-surface-2)] overflow-hidden";

  const header = document.createElement("div");
  header.className =
    "flex h-8 shrink-0 items-center gap-1 border-b border-[var(--sat-layout-border)] px-1.5";

  const backButton = mountVanillaButton({
    type: "button",
    ariaLabel: "Back to tags",
    className:
      "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => {
      if (!disposed) props.onBack();
    },
  });
  const backIcon = createIconSvg("arrow-left", { size: 14, stroke: 1.75 });
  if (backIcon) backButton.element.appendChild(backIcon);
  disposables.add(() => backButton.destroy());
  header.appendChild(backButton.element);

  const nav = document.createElement("nav");
  nav.setAttribute("aria-label", "Tag path");
  nav.className = "flex min-w-0 flex-1 items-center sat-type-title";
  const hash = createIconSvg("hash", {
    size: 12,
    stroke: 2,
    className: "mr-0.5 shrink-0 text-[var(--sat-text-muted)]",
  });
  if (hash) nav.appendChild(hash);
  if (props.tag === null) {
    const span = document.createElement("span");
    span.className = "truncate text-[var(--sat-text-primary)]";
    span.textContent = "Untagged";
    nav.appendChild(span);
  } else {
    const segments = props.tag.split("/");
    segments.forEach((segment, index) => {
      const path = segments.slice(0, index + 1).join("/");
      const isLast = index === segments.length - 1;
      const part = document.createElement("span");
      part.className = "flex min-w-0 items-center";
      if (index > 0) {
        const slash = document.createElement("span");
        slash.className = "text-[var(--sat-text-faint)]";
        slash.textContent = "/";
        part.appendChild(slash);
      }
      if (isLast) {
        const leaf = document.createElement("span");
        leaf.className =
          "truncate font-medium text-[var(--sat-text-primary)]";
        leaf.textContent = segment;
        part.appendChild(leaf);
      } else {
        const button = mountVanillaButton({
          type: "button",
          className:
            "inline-flex h-auto min-w-0 cursor-pointer items-center rounded-[var(--sat-radius-sm)] px-0 py-0 sat-type-title font-normal text-[var(--sat-text-secondary)] hover:bg-transparent hover:text-[var(--sat-text-primary)]",
          onClick: () => {
            if (!disposed) props.onOpenScope(path);
          },
        });
        const leaf = document.createElement("span");
        leaf.className = "truncate";
        leaf.textContent = segment;
        button.element.appendChild(leaf);
        disposables.add(() => button.destroy());
        part.appendChild(button.element);
      }
      nav.appendChild(part);
    });
  }
  header.appendChild(nav);

  const count = document.createElement("span");
  count.className =
    "shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-muted)]";
  count.textContent = String(props.notes.length);
  header.appendChild(count);
  root.appendChild(header);
  containerEl.appendChild(root);

  if (props.notes.length === 0) {
    const empty = document.createElement("div");
    empty.className =
      "flex flex-1 items-center justify-center px-6 pb-8 text-center";
    const message = document.createElement("p");
    message.className =
      "sat-type-compact text-[var(--sat-text-muted)]";
    message.textContent = "No notes here.";
    empty.appendChild(message);
    root.appendChild(empty);
  } else {
    const scroll = document.createElement("div");
    scroll.className = "min-h-0 flex-1 overflow-auto px-2 py-1.5";
    const inner = document.createElement("div");
    inner.className = "relative w-full";
    scroll.appendChild(inner);
    root.appendChild(scroll);

    const ambiguous = new Set<string>();
    const seen = new Map<string, number>();
    for (const path of props.notes) {
      const name = stemOf(path);
      seen.set(name, (seen.get(name) ?? 0) + 1);
    }
    for (const [name, occurrences] of seen) {
      if (occurrences > 1) ambiguous.add(name);
    }

    const notes = props.notes;
    const rowStores = new WeakMap<HTMLElement, DisposableStore>();
    virtualList = bindVirtualList({
      scrollEl: scroll,
      innerEl: inner,
      count: () => notes.length,
      estimateSize: () => 26,
      overscan: 10,
      initialRect: { width: 300, height: 600 },
      getItemKey: (index) => notes[index] ?? `missing:${index}`,
      createRow: (item) => {
        const path = notes[item.index] ?? "";
        const name = stemOf(path);
        const folder = dirname(path);
        const store = new DisposableStore();
        const row = document.createElement("div");
        row.className =
          "group absolute left-0 top-0 flex w-full cursor-pointer items-center gap-1.5 rounded-[var(--sat-radius-md)] px-1.5 sat-type-body text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] focus-visible:bg-[var(--sat-surface-3)]";
        row.setAttribute("role", "treeitem");
        row.tabIndex = 0;
        row.addEventListener("click", () => {
          if (!disposed) props.onOpen(path);
        });
        row.addEventListener("keydown", (event) => {
          if (disposed) return;
          const key = (event as KeyboardEvent).key;
          if (key === "Enter" || key === " ") {
            event.preventDefault();
            props.onOpen(path);
          }
        });
        const fileIcon = createIconSvg("file-text", {
          size: 12,
          stroke: 1.75,
          className:
            "shrink-0 text-[var(--sat-text-muted)] group-hover:text-[var(--sat-text-secondary)]",
        });
        if (fileIcon) row.appendChild(fileIcon);
        const label = document.createElement("span");
        label.className = "min-w-0 flex-1 truncate";
        label.textContent = name;
        row.appendChild(label);
        if (ambiguous.has(name) && folder) {
          const folderEl = document.createElement("span");
          folderEl.className =
            "max-w-[45%] shrink-0 truncate sat-type-micro text-[var(--sat-text-faint)]";
          folderEl.textContent = folder;
          row.appendChild(folderEl);
        }
        rowStores.set(row, store);
        return row;
      },
      destroyRow: (el) => {
        rowStores.get(el)?.dispose();
        rowStores.delete(el);
      },
    });
  }

  return {
    element: root,
    destroy() {
      if (disposed) return;
      disposed = true;
      virtualList?.dispose();
      virtualList = null;
      disposables.dispose();
      root.remove();
    },
  };
}
