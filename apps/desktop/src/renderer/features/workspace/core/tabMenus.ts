import { glyphSvg, type GlyphName } from "@workspace/ui/components/icons";
import { DisposableStore } from "@workspace/utils";
import { createDomElement } from "./WorkspaceItem";
import type { WorkspaceLeaf } from "./WorkspaceLeaf";

const VIEW_TYPE_GLYPHS: Record<string, GlyphName> = {
  "file-explorer": "folder",
  search: "search",
  bookmarks: "bookmark",
  "recent-files": "clock",
  backlinks: "link",
  "outgoing-links": "link",
  tags: "tag",
  assets: "photo",
  "daily-calendar": "calendar",
  calendar: "calendar",
  graph: "git-fork",
  markdown: "file-text",
  empty: "file-text",
  canvas: "layout-grid",
  drawing: "pencil",
  kanban: "kanban",
  base: "table",
  "editor-lens": "gauge",
};

export function glyphForViewType(viewType: string): GlyphName {
  return VIEW_TYPE_GLYPHS[viewType] ?? "file-text";
}

export function createHeaderTabItem(options: {
  leaf: WorkspaceLeaf;
  index: number;
  isActive: boolean;
  isProxy: boolean;
  inDock: boolean;
  store: DisposableStore;
  onSelect: () => void;
  onClose: () => void;
  onContextMenu: (event: MouseEvent) => void;
}): HTMLElement {
  const { leaf, isActive, isProxy, inDock, store, onSelect, onClose, onContextMenu } = options;
  const item = createDomElement(
    "span",
    [
      "workspace-tab-header-item",
      !inDock ? "sat-tab-shell" : "",
      !inDock && isActive ? "sat-tab-active" : "",
    ]
      .filter(Boolean)
      .join(" "),
  );
  item.dataset.leafId = leaf.id;
  const button = createDomElement(
    "button",
    [
      "workspace-tab-header",
      isActive ? "mod-active" : "",
      isProxy ? "mod-spine-proxy" : "",
      leaf.pinned ? "mod-pinned" : "",
    ]
      .filter(Boolean)
      .join(" "),
  );
  button.type = "button";
  button.setAttribute("role", "tab");
  button.setAttribute("aria-selected", String(isActive));
  button.setAttribute("aria-label", leaf.getTitle());
  button.dataset.leafId = leaf.id;
  if (isProxy) button.dataset.spineProxy = "true";

  const glyph = createDomElement("span", "workspace-tab-header-glyph");
  glyph.innerHTML = glyphSvg(glyphForViewType(leaf.viewType), 15, 1.75);
  glyph.setAttribute("aria-hidden", "true");
  const title = createDomElement(
    "span",
    "workspace-tab-header-title",
    leaf.getTitle(),
  );
  if (leaf.pinned) {
    const pin = createDomElement("span", "workspace-tab-pin-mark");
    pin.innerHTML = glyphSvg("pin", 12, 1.75);
    pin.setAttribute("aria-hidden", "true");
    button.append(glyph, title, pin);
  } else {
    button.append(glyph, title);
  }
  leaf.tabHeaderEl = button;

  const closeButton = createDomElement(
    "button",
    "workspace-tab-header-close sat-tab-close sat-type-compact",
  );
  closeButton.innerHTML = glyphSvg("x", 14, 1.75);
  closeButton.type = "button";
  closeButton.setAttribute("aria-label", `Close ${leaf.getTitle()}`);
  closeButton.dataset.leafId = leaf.id;

  store.addEventListener(button, "click", onSelect);
  store.addEventListener(button, "contextmenu", (e) => onContextMenu(e as MouseEvent));
  store.addEventListener(closeButton, "click", (e) => {
    e.stopPropagation();
    onClose();
  });
  item.append(button, closeButton);
  return item;
}

export function createHeaderNewTabButton(
  store: DisposableStore,
  onClick: () => void,
): HTMLButtonElement {
  const button = createDomElement(
    "button",
    "workspace-tab-new-button basalt-no-drag-region sat-type-compact",
  );
  button.innerHTML = glyphSvg("plus", 16, 2);
  button.type = "button";
  button.dataset.headerSlot = "new-tab";
  button.setAttribute("aria-label", "New tab");
  store.addEventListener(button, "click", onClick);
  return button;
}

export function createHeaderOverflowButton(
  store: DisposableStore,
  expanded: boolean,
  onClick: () => void,
): { button: HTMLButtonElement; badge: HTMLElement } {
  const button = createDomElement(
    "button",
    "workspace-tab-overflow-button basalt-no-drag-region sat-type-compact",
  );
  button.innerHTML = glyphSvg("chevron-down", 14, 1.75);
  const badge = createDomElement(
    "span",
    "workspace-tab-overflow-badge sat-type-label",
  );
  badge.hidden = true;
  button.append(badge);
  button.type = "button";
  button.dataset.headerSlot = "tab-list";
  button.setAttribute("aria-label", "Show all tabs");
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", String(expanded));
  store.addEventListener(button, "click", onClick);
  return { button, badge };
}

export function captureTabRects(headerEl: HTMLElement): Map<string, DOMRect> {
  const rects = new Map<string, DOMRect>();
  for (const child of Array.from(headerEl.children)) {
    if (!(child instanceof HTMLElement)) continue;
    const leafId =
      child.dataset.leafId ??
      child.querySelector<HTMLElement>("[data-leaf-id]")?.dataset.leafId;
    if (!leafId) continue;
    const rect = child.getBoundingClientRect();
    if (rect.width > 0) rects.set(leafId, rect);
  }
  return rects;
}

export function animateTabReflow(
  headerEl: HTMLElement,
  prevRects: Map<string, DOMRect>,
): void {
  if (prevRects.size === 0) return;
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }
  for (const child of Array.from(headerEl.children)) {
    if (!(child instanceof HTMLElement) || typeof child.animate !== "function") {
      continue;
    }
    const leafId =
      child.dataset.leafId ??
      child.querySelector<HTMLElement>("[data-leaf-id]")?.dataset.leafId;
    if (!leafId) continue;
    const prev = prevRects.get(leafId);
    if (!prev) continue;
    const next = child.getBoundingClientRect();
    const dx = prev.left - next.left;
    const dy = prev.top - next.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    child.animate(
      [
        { transform: `translate(${dx}px, ${dy}px)` },
        { transform: "translate(0, 0)" },
      ],
      { duration: 150, easing: "cubic-bezier(0.2, 0, 0, 1)" },
    );
  }
}

export function updateTabOverflowBadge(
  headerEl: HTMLElement,
  overflowButtonEl: HTMLElement | null,
  badgeEl: HTMLElement | null,
  inSidedock: boolean,
): void {
  if (!badgeEl || !overflowButtonEl) return;
  const headerRect = headerEl.getBoundingClientRect();
  if (headerRect.width <= 0) {
    badgeEl.hidden = true;
    if (inSidedock) overflowButtonEl.hidden = true;
    return;
  }
  const style = getComputedStyle(headerEl);
  const padRight = Number.parseFloat(style.paddingRight) || 0;
  const rightLimit = headerRect.right - padRight - (inSidedock ? 28 : 64);
  let hiddenCount = 0;
  for (const child of Array.from(headerEl.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (!child.classList.contains("workspace-tab-header-item")) continue;
    if (inSidedock) child.hidden = false;
    const rect = child.getBoundingClientRect();
    if (rect.width > 0 && rect.right > rightLimit) {
      hiddenCount += 1;
      if (inSidedock) child.hidden = true;
    }
  }
  badgeEl.textContent = hiddenCount > 0 ? String(hiddenCount) : "";
  badgeEl.hidden = hiddenCount === 0;
  if (inSidedock) {
    overflowButtonEl.hidden = hiddenCount === 0;
  } else {
    overflowButtonEl.hidden = false;
  }
}

export function positionMenuUnderButton(
  containerEl: HTMLElement,
  buttonEl: HTMLElement | null,
  menuEl: HTMLElement | null,
): void {
  if (!menuEl || !buttonEl) return;
  const containerRect = containerEl.getBoundingClientRect();
  const buttonRect = buttonEl.getBoundingClientRect();
  menuEl.style.top = `${Math.max(0, buttonRect.bottom - containerRect.top)}px`;
}

export interface OverflowMenuOptions {
  menuEl: HTMLElement;
  headerEl: HTMLElement;
  leaves: readonly WorkspaceLeaf[];
  currentTab: number;
  stacked: boolean;
  inSidedock: boolean;
  onSelectLeaf: (index: number) => void;
  onPaneAction: (action: "split-right" | "split-down" | "toggle-stacked" | "close-all-tabs") => void;
  onCloseMenu: () => void;
}

export function buildOverflowMenuItems(options: OverflowMenuOptions): void {
  const {
    menuEl,
    headerEl,
    leaves,
    currentTab,
    stacked,
    inSidedock,
    onSelectLeaf,
    onPaneAction,
    onCloseMenu,
  } = options;
  menuEl.replaceChildren();
  const hiddenLeafIds = new Set<string>();
  if (inSidedock) {
    for (const child of Array.from(headerEl.children)) {
      if (
        child instanceof HTMLElement &&
        child.classList.contains("workspace-tab-header-item") &&
        child.hidden &&
        child.dataset.leafId
      ) {
        hiddenLeafIds.add(child.dataset.leafId);
      }
    }
  }
  leaves.forEach((leaf, index) => {
    if (inSidedock && hiddenLeafIds.size > 0 && !hiddenLeafIds.has(leaf.id)) {
      return;
    }
    const item = createDomElement(
      "button",
      index === currentTab
        ? "workspace-tab-overflow-item mod-active sat-type-compact"
        : "workspace-tab-overflow-item sat-type-compact",
    );
    const icon = createDomElement("span", "workspace-tab-overflow-icon");
    icon.innerHTML = glyphSvg(glyphForViewType(leaf.viewType), 14, 1.75);
    icon.setAttribute("aria-hidden", "true");
    const label = createDomElement(
      "span",
      "workspace-tab-overflow-label",
      leaf.getTitle(),
    );
    item.append(icon, label);
    item.type = "button";
    item.setAttribute("role", "menuitem");
    item.setAttribute("aria-label", leaf.getTitle());
    item.dataset.leafId = leaf.id;
    item.addEventListener(
      "click",
      () => {
        onCloseMenu();
        onSelectLeaf(index);
      },
      { once: true },
    );
    menuEl.append(item);
  });
  if (inSidedock) return;
  const separator = createDomElement("div", "workspace-tab-overflow-separator");
  separator.setAttribute("role", "separator");
  menuEl.append(separator);

  const paneActions: Array<{
    action: "split-right" | "split-down" | "toggle-stacked" | "close-all-tabs";
    label: string;
  }> = [
    { action: "split-right", label: "Split right" },
    { action: "split-down", label: "Split down" },
    { action: "toggle-stacked", label: "Toggle stacked tabs" },
    { action: "close-all-tabs", label: "Close all tabs" },
  ];
  for (const { action, label } of paneActions) {
    const item = createDomElement(
      "button",
      action === "toggle-stacked" && stacked
        ? "workspace-tab-overflow-item mod-active sat-type-compact"
        : "workspace-tab-overflow-item sat-type-compact",
      label,
    );
    item.type = "button";
    item.setAttribute("role", "menuitem");
    item.dataset.paneAction = action;
    item.addEventListener(
      "click",
      () => {
        onCloseMenu();
        onPaneAction(action);
      },
      { once: true },
    );
    menuEl.append(item);
  }
}

export interface TabContextMenuOptions {
  containerEl: HTMLElement;
  leaf: WorkspaceLeaf;
  index: number;
  clientX: number;
  clientY: number;
  inSidedock: boolean;
  store: DisposableStore;
  onCloseLeaf: (leaf: WorkspaceLeaf) => void;
  onCloseOthers: (leaf: WorkspaceLeaf) => void;
  onCloseToRight: (index: number) => void;
  onSplit: (leaf: WorkspaceLeaf, direction: "split-right" | "split-down") => void;
}

export function openTabContextMenu(options: TabContextMenuOptions): HTMLElement {
  options.store.clear();
  const menu = createDomElement(
    "div",
    "workspace-tab-overflow-menu workspace-tab-context-menu sat-type-compact",
  );
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", `Tab actions for ${options.leaf.getTitle()}`);

  const closeMenu = () => {
    options.store.clear();
    menu.remove();
  };

  const addItem = (label: string, onSelect: () => void) => {
    const btn = createDomElement(
      "button",
      "workspace-tab-overflow-item sat-type-compact",
      label,
    );
    btn.type = "button";
    btn.setAttribute("role", "menuitem");
    options.store.addEventListener(btn, "click", () => {
      closeMenu();
      onSelect();
    });
    menu.append(btn);
  };

  addItem(options.leaf.pinned ? "Unpin tab" : "Pin tab", () => {
    options.leaf.togglePinned();
  });
  addItem("Close", () => options.onCloseLeaf(options.leaf));
  addItem("Close other tabs", () => options.onCloseOthers(options.leaf));
  addItem("Close tabs to the right", () => options.onCloseToRight(options.index));

  const path = options.leaf.state.path;
  if (typeof path === "string" && path.length > 0 && !path.startsWith("view://")) {
    const sep = createDomElement("div", "workspace-tab-overflow-separator");
    sep.setAttribute("role", "separator");
    menu.append(sep);
    addItem("Copy path", () => {
      void navigator.clipboard?.writeText(path);
    });
  }

  if (!options.inSidedock) {
    const sep = createDomElement("div", "workspace-tab-overflow-separator");
    sep.setAttribute("role", "separator");
    menu.append(sep);
    addItem("Split right", () => options.onSplit(options.leaf, "split-right"));
    addItem("Split down", () => options.onSplit(options.leaf, "split-down"));
  }

  const hostRect = options.containerEl.getBoundingClientRect();
  menu.style.left = `${Math.max(4, options.clientX - hostRect.left)}px`;
  menu.style.top = `${Math.max(4, options.clientY - hostRect.top)}px`;
  menu.style.right = "auto";
  options.containerEl.append(menu);

  const onPointerDown = (event: Event) => {
    const target = event.target as Node | null;
    if (target && menu.contains(target)) return;
    closeMenu();
  };
  const onKeyDown = (event: Event) => {
    if ((event as KeyboardEvent).key === "Escape") closeMenu();
  };
  document.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("keydown", onKeyDown);
  options.store.add(() => {
    document.removeEventListener("pointerdown", onPointerDown);
    document.removeEventListener("keydown", onKeyDown);
  });

  return menu;
}
