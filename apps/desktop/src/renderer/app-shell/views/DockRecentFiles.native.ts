import { createIconSvg } from "@workspace/icons";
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
import { prefersReducedMotion } from "@workspace/ui/lib/reducedMotion";
import { ReflowPlayer, type ReflowStep } from "@workspace/ui/lib/reflowPlayer";
import { stemOf } from "@workspace/ui";
import {
  DisposableStore,
  computed,
  effect,
  signal,
} from "@workspace/utils/pure";
import type { VirtualItem } from "@tanstack/virtual-core";
import {
  buildDisambiguators,
  isRecentFilePath,
  type RecentFilesViewsLike,
} from "./recentFilesModel";

export type { RecentFilesViewsLike } from "./recentFilesModel";

type RowControl = ReturnType<typeof mountVanillaButton>;

export interface MountDockRecentFilesOptions {
  paths: readonly string[];
  onOpenNote: (path: string) => void;
  onClear: () => void;
  onRemove: (path: string) => void;
  activePath?: string | null;
  views?: RecentFilesViewsLike | null;
}

export interface DockRecentFilesUpdate {
  paths?: readonly string[];
  activePath?: string | null;
  views?: RecentFilesViewsLike | null;
  onOpenNote?: (path: string) => void;
  onClear?: () => void;
  onRemove?: (path: string) => void;
}

export interface DockRecentFilesHandle {
  readonly element: HTMLDivElement;
  update(next: DockRecentFilesUpdate): void;
  destroy(): void;
}

const RECENT_ROW_STRIDE_PX = 29;

function copyText(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => {});
}

function captureRowRects(scrollEl: HTMLElement): Map<string, DOMRect> {
  const rects = new Map<string, DOMRect>();
  for (const row of scrollEl.querySelectorAll<HTMLElement>(
    "li[data-recent-path]",
  )) {
    const path = row.dataset.recentPath;
    if (!path || rects.has(path)) continue;
    const rect = row.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    rects.set(path, rect);
  }
  return rects;
}

function playRowReflow(
  scrollEl: HTMLElement,
  previousRects: ReadonlyMap<string, DOMRect>,
  player: ReflowPlayer,
): void {
  const steps: ReflowStep[] = [];
  for (const row of scrollEl.querySelectorAll<HTMLElement>(
    "li[data-recent-path]",
  )) {
    const path = row.dataset.recentPath;
    if (!path) continue;
    const previous = previousRects.get(path);
    if (!previous) continue;
    const next = row.getBoundingClientRect();
    const dx = previous.left - next.left;
    const dy = previous.top - next.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    steps.push({
      element: row,
      dx,
      dy,
      independentTranslate: true,
    });
  }
  if (steps.length > 0) player.play(steps);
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
  let views: RecentFilesViewsLike | null = initial.views ?? null;

  const pathsSig = signal<readonly string[]>(initial.paths);
  const activePathSig = signal<string | null>(initial.activePath ?? null);
  const filteredPaths = computed<readonly string[]>(() =>
    pathsSig.get().filter(isRecentFilePath),
  );
  const reflow = new ReflowPlayer(prefersReducedMotion());
  let pendingReflow: Map<string, DOMRect> | null = null;

  const root = document.createElement("div");
  root.className =
    "flex h-full min-h-0 flex-col text-[var(--sat-text-primary)]";

  const header = document.createElement("div");
  header.className =
    "flex h-8 shrink-0 items-center justify-between gap-2 px-2 pt-1 text-[var(--sat-text-muted)]";
  const headerTitle = document.createElement("span");
  headerTitle.className =
    "sat-type-compact font-medium text-[var(--sat-text-secondary)]";
  headerTitle.textContent = "Recent files";

  const clearBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Clear recent files",
    className:
      "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)] transition-colors",
    onClick: () => {
      if (!destroyed) onClear();
    },
  });
  const clearIcon = createIconSvg("trash", { size: 14 });
  if (clearIcon) clearBtn.element.appendChild(clearIcon);
  disposables.add(() => clearBtn.destroy());
  header.append(headerTitle);

  const scrollEl = document.createElement("div");
  scrollEl.className =
    "flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-1.5 pb-2 basalt-slim-scroll";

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
  let rowSignatures = new WeakMap<HTMLElement, string>();
  const disambiguatorCache = new WeakMap<
    readonly string[],
    Map<string, string>
  >();
  const disambiguatorsFor = (paths: readonly string[]): Map<string, string> => {
    let map = disambiguatorCache.get(paths);
    if (!map) {
      map = buildDisambiguators(paths);
      disambiguatorCache.set(paths, map);
    }
    return map;
  };

  const destroyRowControls = (el: HTMLElement): void => {
    const controls = rowControls.get(el);
    if (!controls) return;
    for (const control of controls) control.destroy();
    rowControls.delete(el);
  };

  const renderRowAt = (el: HTMLElement, index: number): void => {
    const paths = filteredPaths.peek();
    const path = paths[index];
    if (path === undefined) return;
    const title = stemOf(path);
    const context = disambiguatorsFor(paths).get(path) ?? "";
    const glyph = views?.getIconForPath(path) ?? "file-text";
    const activePath = activePathSig.peek();
    const isActive = Boolean(activePath && path === activePath);
    const signature = `${path}|${isActive ? "1" : "0"}|${context}|${glyph}`;
    if (rowSignatures.get(el) === signature) return;
    rowSignatures.set(el, signature);

    destroyRowControls(el);
    el.replaceChildren();
    el.className = "";
    el.dataset.recentPath = path;

    const row = document.createElement("div");
    row.dataset.recentRow = "true";
    row.className = `group relative flex h-7 items-center rounded-[var(--sat-radius-sm)] transition-colors hover:bg-[var(--sat-wash-hover)]${
      isActive ? " bg-[var(--sat-wash-active)]" : ""
    }`;

    const openBtn = mountVanillaButton({
      type: "button",
      ariaLabel: context ? `${title}, ${context}` : title,
      attributes: {
        "data-recent-row-action": "true",
        "data-recent-action": "open",
      },
      className: `flex h-full min-w-0 flex-1 items-center justify-start gap-1.5 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-left text-[var(--sat-text-primary)] hover:bg-transparent outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]${
        isActive ? " font-medium" : " font-normal"
      }`,
      onClick: () => {
        if (!destroyed) onOpenNote(path);
      },
    });
    const fileIcon = createIconSvg(glyph, {
      size: 14,
      className: "shrink-0 text-[var(--sat-text-muted)]",
    });
    if (fileIcon) openBtn.element.appendChild(fileIcon);
    const label = document.createElement("span");
    label.className = "flex min-w-0 flex-1 items-baseline gap-1";
    const titleSpan = document.createElement("span");
    titleSpan.className = "min-w-0 truncate text-left";
    titleSpan.textContent = title;
    label.appendChild(titleSpan);
    if (context) {
      const contextSpan = document.createElement("span");
      contextSpan.className =
        "min-w-0 max-w-[60%] shrink-0 truncate sat-type-micro text-[var(--sat-text-muted)] transition-opacity group-hover:opacity-0";
      contextSpan.textContent = `· ${context}`;
      label.appendChild(contextSpan);
    }
    openBtn.element.appendChild(label);

    const removeBtn = mountVanillaButton({
      type: "button",
      ariaLabel: `Remove ${title}${context ? ` in ${context}` : ""} from recent files`,
      attributes: { "data-recent-action": "remove" },
      className:
        "absolute right-1 inline-flex size-5 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] opacity-0 transition-opacity hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-state-danger)] group-focus-within:opacity-100 group-hover:opacity-100 outline-hidden focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
      onClick: () => {
        if (!destroyed) onRemove(path);
      },
    });
    const removeIcon = createIconSvg("x", { size: 12 });
    if (removeIcon) removeBtn.element.appendChild(removeIcon);

    row.append(openBtn.element, removeBtn.element);
    el.appendChild(row);
    rowControls.set(el, [openBtn, removeBtn]);
  };

  const updateChrome = (): void => {
    if (destroyed) return;
    const count = filteredPaths.peek().length;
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
    estimateSize: () => RECENT_ROW_STRIDE_PX,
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
      rowSignatures.delete(el);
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
      const previous = pendingReflow;
      pendingReflow = null;
      if (previous && previous.size > 0) {
        playRowReflow(scrollEl, previous, reflow);
      }
    }),
  );

  return {
    element: root,
    update(next) {
      if (destroyed) return;
      if (next.onOpenNote) onOpenNote = next.onOpenNote;
      if (next.onClear) onClear = next.onClear;
      if (next.onRemove) onRemove = next.onRemove;
      if ("views" in next) {
        const nextViews = next.views ?? null;
        if (nextViews !== views) {
          views = nextViews;
          rowSignatures = new WeakMap<HTMLElement, string>();
          virtualList.refresh();
        }
      }
      if (next.paths !== undefined) {
        const previousPaths = filteredPaths.peek();
        const nextPaths = next.paths.filter(isRecentFilePath);
        const orderChanged =
          previousPaths.length !== nextPaths.length ||
          previousPaths.some((path, index) => path !== nextPaths[index]);
        const reduced = prefersReducedMotion();
        reflow.setReducedMotion(reduced);
        if (orderChanged) {
          if (reduced) {
            pendingReflow = null;
          } else {
            reflow.cancel();
            pendingReflow = captureRowRects(scrollEl);
          }
        }
        pathsSig.set(next.paths);
      }
      if ("activePath" in next) {
        activePathSig.set(next.activePath ?? null);
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      pendingReflow = null;
      reflow.dispose();
      virtualList.dispose();
      disposables.dispose();
      for (const el of Array.from(rowControls.keys())) {
        destroyRowControls(el);
      }
      root.remove();
    },
  };
}
