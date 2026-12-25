import { createIconSvg } from "@workspace/icons";
import { dirname, stemOf } from "@workspace/ui";
import {
  mountVanillaButton,
  mountVanillaMenu,
  type VanillaMenu,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  bindVirtualList,
  type VirtualListHandle,
} from "@workspace/ui/lib/dom-signals-virtual";
import {
  DisposableStore,
  computed,
  effect,
  signal,
} from "@workspace/utils/pure";
import type { VirtualItem } from "@tanstack/virtual-core";

type RowControl = ReturnType<typeof mountVanillaButton>;

export interface MountDockRecentFilesOptions {
  paths: readonly string[];
  onOpenNote: (path: string) => void;
  onClear: () => void;
  onRemove: (path: string) => void;
  activePath?: string | null;
}

export interface DockRecentFilesUpdate {
  paths?: readonly string[];
  activePath?: string | null;
  onOpenNote?: (path: string) => void;
  onClear?: () => void;
  onRemove?: (path: string) => void;
}

export interface DockRecentFilesHandle {
  readonly element: HTMLDivElement;
  update(next: DockRecentFilesUpdate): void;
  destroy(): void;
}

function isRecentFilePath(path: string): boolean {
  return (
    Boolean(path) &&
    !path.startsWith("folder://") &&
    !path.startsWith("view://")
  );
}

function copyText(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => {});
}

export function mountDockRecentFiles(
  containerEl: HTMLElement,
  initial: MountDockRecentFilesOptions,
): DockRecentFilesHandle {
  const disposables = new DisposableStore();
  let destroyed = false;
  let onOpenNote = initial.onOpenNote;
  let onClear = initial.onClear;
  let onRemove = initial.onRemove;

  const pathsSig = signal<readonly string[]>(initial.paths);
  const activePathSig = signal<string | null>(initial.activePath ?? null);
  const filteredPaths = computed<readonly string[]>(() =>
    pathsSig.get().filter(isRecentFilePath),
  );

  const root = document.createElement("div");
  root.className =
    "flex h-full min-h-0 flex-col text-[var(--sat-text-primary)]";

  const header = document.createElement("div");
  header.className =
    "flex h-8 shrink-0 items-center justify-between gap-2 px-2.5 pt-1 text-[var(--sat-text-muted)]";
  const countWrap = document.createElement("span");
  countWrap.className = "sat-type-micro tabular-nums";
  const countEl = document.createElement("span");
  countEl.setAttribute("data-testid", "recents-count");
  const suffixNode = document.createTextNode(" files");
  countWrap.append(countEl, suffixNode);

  const clearBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Clear recent files",
    className:
      "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)]",
    onClick: () => {
      if (!destroyed) onClear();
    },
  });
  const clearIcon = createIconSvg("trash", { size: 14 });
  if (clearIcon) clearBtn.element.appendChild(clearIcon);
  disposables.add(() => clearBtn.destroy());
  header.append(countWrap);

  const scrollEl = document.createElement("div");
  scrollEl.className =
    "flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-1 pb-2 basalt-slim-scroll";

  const emptyEl = document.createElement("div");
  emptyEl.className =
    "flex h-full min-h-0 flex-col items-center justify-center p-4 text-center sat-type-compact text-[var(--sat-text-muted)]";
  const emptyIcon = createIconSvg("clock", {
    size: 24,
    className: "mb-2 opacity-40 text-[var(--sat-text-muted)]",
  });
  const emptyTitle = document.createElement("p");
  emptyTitle.className =
    "font-medium text-[var(--sat-text-primary)] mb-1";
  emptyTitle.textContent = "No recent files";
  const emptyHint = document.createElement("p");
  emptyHint.className = "max-w-44 sat-type-label leading-relaxed";
  emptyHint.textContent = "Notes you open show up here, newest first.";
  if (emptyIcon) emptyEl.appendChild(emptyIcon);
  emptyEl.append(emptyTitle, emptyHint);

  const listEl = document.createElement("ul");
  listEl.className = "relative m-0 list-none p-0";
  listEl.style.position = "relative";
  listEl.style.width = "100%";
  scrollEl.append(emptyEl, listEl);
  root.append(header, scrollEl);
  containerEl.replaceChildren(root);

  const rowControls = new Map<HTMLElement, RowControl[]>();

  const destroyRowControls = (el: HTMLElement): void => {
    const controls = rowControls.get(el);
    if (!controls) return;
    for (const control of controls) control.destroy();
    rowControls.delete(el);
  };

  const renderRowAt = (el: HTMLElement, index: number): void => {
    const path = filteredPaths.peek()[index];
    if (path === undefined) return;
    destroyRowControls(el);
    el.replaceChildren();
    el.className = "group relative flex h-[26px] items-center";
    el.dataset.recentPath = path;

    const title = stemOf(path);
    const folder = dirname(path);
    const activePath = activePathSig.peek();
    const isActive = Boolean(activePath && path === activePath);

    const li = el as HTMLLIElement;
    li.setAttribute("role", "listitem");
    li.classList.add(
      "rounded-[var(--sat-radius-sm)]",
      "hover:bg-[var(--sat-surface-2)]",
    );
    if (isActive) li.classList.add("bg-[var(--sat-surface-2)]");

    const openBtn = mountVanillaButton({
      type: "button",
      ariaLabel: title,
      attributes: {
        "data-recent-row-action": "true",
        "data-recent-action": "open",
      },
      className: `flex h-full min-w-0 flex-1 items-center justify-start gap-1.5 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact font-normal text-[var(--sat-text-primary)] hover:bg-transparent${isActive ? " font-medium" : ""}`,
      onClick: () => {
        if (!destroyed) onOpenNote(path);
      },
    });
    const fileIcon = createIconSvg("file-text", {
      size: 14,
      className: "shrink-0 text-[var(--sat-text-muted)]",
    });
    if (fileIcon) openBtn.element.appendChild(fileIcon);
    const titleSpan = document.createElement("span");
    titleSpan.className = "min-w-0 flex-1 truncate text-left";
    titleSpan.textContent = title;
    openBtn.element.appendChild(titleSpan);
    if (folder) {
      const folderSpan = document.createElement("span");
      folderSpan.className =
        "max-w-[42%] shrink-0 truncate sat-type-micro text-[var(--sat-text-muted)] opacity-60 transition-opacity group-hover:opacity-0 group-focus-within:opacity-0";
      folderSpan.textContent = folder;
      openBtn.element.appendChild(folderSpan);
    }

    const removeBtn = mountVanillaButton({
      type: "button",
      ariaLabel: `Remove ${title} from recent files`,
      attributes: { "data-recent-action": "remove" },
      className:
        "absolute right-1 inline-flex size-5 cursor-pointer items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-muted)] opacity-0 hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100",
      onClick: () => {
        if (!destroyed) onRemove(path);
      },
    });
    const removeIcon = createIconSvg("x", { size: 12 });
    if (removeIcon) removeBtn.element.appendChild(removeIcon);

    li.append(openBtn.element, removeBtn.element);
    rowControls.set(el, [openBtn, removeBtn]);
  };

  const updateChrome = (): void => {
    if (destroyed) return;
    const count = filteredPaths.peek().length;
    countEl.textContent = String(count);
    suffixNode.textContent = count === 1 ? " file" : " files";
    header.hidden = count === 0;
    if (count === 0) {
      clearBtn.element.remove();
    } else if (!clearBtn.element.isConnected) {
      header.appendChild(clearBtn.element);
    }
    emptyEl.hidden = count > 0;
    listEl.hidden = count === 0;
  };

  const contextAnchor = document.createElement("div");
  contextAnchor.setAttribute("aria-hidden", "true");
  contextAnchor.style.position = "fixed";
  contextAnchor.style.width = "0px";
  contextAnchor.style.height = "0px";
  contextAnchor.style.pointerEvents = "none";
  contextAnchor.tabIndex = -1;
  document.body.appendChild(contextAnchor);
  disposables.add(() => contextAnchor.remove());
  let contextTarget: string | null = null;
  const contextMenu: VanillaMenu = mountVanillaMenu({
    open: false,
    modal: "pointer",
    triggerEl: contextAnchor,
    side: "bottom",
    align: "start",
    sideOffset: 2,
    contentAttributes: {
      "data-slot": "context-menu-content",
      "aria-label": "Recent file actions",
    },
    items: [],
    onOpenChange: (open) => contextMenu.setOpen(open),
    onAction: (value) => {
      contextMenu.setOpen(false);
      const path = contextTarget;
      if (!path) return;
      if (value === "open") onOpenNote(path);
      else if (value === "remove") onRemove(path);
      else if (value === "copy-path") copyText(path);
    },
  });
  disposables.add(() => contextMenu.destroy());

  const openRowMenu = (path: string, x: number, y: number): void => {
    contextTarget = path;
    contextAnchor.style.left = `${x}px`;
    contextAnchor.style.top = `${y}px`;
    const items: VanillaMenuEntry[] = [
      { value: "open", label: "Open" },
      { value: "remove", label: "Remove from recent files" },
      { kind: "separator" },
      { value: "copy-path", label: "Copy path" },
    ];
    contextMenu.update({ items, open: true });
    contextMenu.setOpen(true);
  };

  disposables.addEventListener(scrollEl, "contextmenu", (event) => {
    const mouse = event as MouseEvent;
    const target = (mouse.target as Element | null)?.closest<HTMLElement>(
      "[data-recent-path]",
    );
    const path = target?.dataset.recentPath;
    if (!path) return;
    mouse.preventDefault();
    openRowMenu(path, mouse.clientX, mouse.clientY);
  });

  const rowActionButtons = (): HTMLButtonElement[] =>
    Array.from(
      scrollEl.querySelectorAll<HTMLButtonElement>(
        "[data-recent-row-action]",
      ),
    );
  disposables.addEventListener(root, "keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    if (key !== "ArrowDown" && key !== "ArrowUp") return;
    const buttons = rowActionButtons();
    if (buttons.length === 0) return;
    const target = event.target as HTMLElement | null;
    const current = target?.closest<HTMLButtonElement>(
      "[data-recent-row-action]",
    );
    const index = current ? buttons.indexOf(current) : -1;
    event.preventDefault();
    if (key === "ArrowDown") {
      const next = index === -1 ? 0 : Math.min(buttons.length - 1, index + 1);
      buttons[next]?.focus();
    } else {
      const prev =
        index === -1 ? buttons.length - 1 : Math.max(0, index - 1);
      buttons[prev]?.focus();
    }
  });

  const virtualList: VirtualListHandle = bindVirtualList({
    scrollEl,
    innerEl: listEl,
    count: computed(() => filteredPaths.get().length),
    estimateSize: () => 27,
    overscan: 8,
    initialRect: { width: 300, height: 600 },
    getItemKey: (index) => filteredPaths.peek()[index] ?? index,
    createRow: (item: VirtualItem) => {
      const el = document.createElement("li");
      el.setAttribute("role", "listitem");
      el.style.position = "absolute";
      el.style.top = "0px";
      el.style.left = "0px";
      el.style.width = "100%";
      renderRowAt(el, item.index);
      return el;
    },
    updateRow: (el, item) => renderRowAt(el, item.index),
    destroyRow: (el) => {
      destroyRowControls(el);
    },
    disposables,
  });

  disposables.add(
    effect(() => {
      filteredPaths.get();
      activePathSig.get();
      if (destroyed) return;
      updateChrome();
      virtualList.measure();
      virtualList.refresh();
    }),
  );

  return {
    element: root,
    update(next) {
      if (destroyed) return;
      if (next.onOpenNote) onOpenNote = next.onOpenNote;
      if (next.onClear) onClear = next.onClear;
      if (next.onRemove) onRemove = next.onRemove;
      if (next.paths !== undefined) pathsSig.set(next.paths);
      if ("activePath" in next) {
        activePathSig.set(next.activePath ?? null);
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      virtualList.dispose();
      disposables.dispose();
      for (const el of Array.from(rowControls.keys())) {
        destroyRowControls(el);
      }
      root.remove();
    },
  };
}
