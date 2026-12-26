import { createIconSvg, type IconName } from "@workspace/ui/components/icons";
import { DisposableStore } from "@workspace/utils";
import { createDomElement } from "./WorkspaceItem";
import { type WorkspaceLeaf } from "./WorkspaceLeaf";
import type { WorkspaceTabs } from "./WorkspaceTabs";

/** Resolve the leaf a tab-strip event targets (null for close buttons). */
export function leafFromTabHeader(
  leaves: readonly WorkspaceLeaf[],
  event: Event,
): WorkspaceLeaf | null {
  const target = event.target as HTMLElement | null;
  if (!target || typeof target.closest !== "function") return null;
  if (target.closest(".workspace-tab-header-inner-close-button")) return null;
  const header = target.closest<HTMLElement>(
    ".workspace-tab-header[data-leaf-id]",
  );
  const id = header?.dataset.leafId;
  if (!id) return null;
  return leaves.find((leaf) => leaf.id === id) ?? null;
}

/** Mutate one leaf-owned tab header's active state in place. */
export function applyTabHeaderActiveState(
  leaf: WorkspaceLeaf,
  active: boolean,
  stacked: boolean,
): void {
  const header = leaf.tabHeaderEl;
  header.classList.toggle("is-active", active);
  header.classList.toggle("mod-active", active);
  header.setAttribute("aria-selected", String(active));
  header.tabIndex = active ? 0 : -1;
  if (stacked) header.dataset.active = String(active);
}

/** Mutate one leaf-owned tab header's state in place. */
export function applyTabHeaderState(
  leaf: WorkspaceLeaf,
  index: number,
  currentTab: number,
  stacked: boolean,
): void {
  const header = leaf.tabHeaderEl;
  const active = index === currentTab;
  leaf.updateTabHeader();
  header.hidden = false;
  applyTabHeaderActiveState(leaf, active, stacked);
  if (stacked) {
    header.classList.add("workspace-stacked-spine");
    header.dataset.stackedTabId = leaf.id;
  } else {
    header.classList.remove("workspace-stacked-spine");
    delete header.dataset.stackedTabId;
    delete header.dataset.active;
  }
}

export function bindTabStripWheel(options: {
  store: DisposableStore;
  innerEl: HTMLElement;
  bodyEl: HTMLElement;
  isStacked: () => boolean;
}): void {
  const { store, innerEl, bodyEl, isStacked } = options;
  store.addEventListener(innerEl, "wheel", (event) => {
    const wheel = event as WheelEvent;
    if (isStacked() || wheel.ctrlKey) return;
    if (Math.abs(wheel.deltaY) <= Math.abs(wheel.deltaX)) return;
    innerEl.scrollLeft += wheel.deltaY;
    wheel.preventDefault();
  });
  store.addEventListener(bodyEl, "wheel", (event) => {
    const wheel = event as WheelEvent;
    if (!isStacked() || wheel.ctrlKey) return;
    const target = wheel.target as HTMLElement | null;
    if (!target || typeof target.closest !== "function") return;
    if (!target.closest(".workspace-stacked-spine")) return;
    if (Math.abs(wheel.deltaY) > Math.abs(wheel.deltaX)) {
      bodyEl.scrollLeft += wheel.deltaY;
      wheel.preventDefault();
    }
  });
}

/** Leaf context menu plus the pane actions it offers. */
export function openLeafContextMenu(options: {
  tabs: WorkspaceTabs;
  containerEl: HTMLElement;
  leaf: WorkspaceLeaf;
  clientX: number;
  clientY: number;
  inSidedock: boolean;
  store: DisposableStore;
  onCloseLeaf: (leaf: WorkspaceLeaf) => void;
  onSplit: (leaf: WorkspaceLeaf, direction: "split-right" | "split-down") => void;
  onOpened?: (menuEl: HTMLElement) => void;
}): HTMLElement {
  const tabs = options.tabs;
  return openTabContextMenu({
    containerEl: options.containerEl,
    leaf: options.leaf,
    index: tabs.leaves.indexOf(options.leaf),
    clientX: options.clientX,
    clientY: options.clientY,
    inSidedock: options.inSidedock,
    store: options.store,
    onCloseLeaf: options.onCloseLeaf,
    onCloseOthers: (target) => {
      for (const item of tabs.leaves.filter(
        (candidate) => candidate !== target && !candidate.pinned,
      )) {
        options.onCloseLeaf(item);
      }
    },
    onCloseToRight: (at) => {
      for (const item of tabs.leaves.slice(at + 1)) {
        if (!item.pinned) options.onCloseLeaf(item);
      }
    },
    onSplit: (target, direction) => {
      tabs.activateLeaf(target);
      options.onSplit(target, direction);
    },
    onOpened: options.onOpened,
  });
}

export function createHeaderNewTabButton(
  store: DisposableStore,
  onClick: () => void,
): HTMLButtonElement {
  const button = createDomElement(
    "button",
    "workspace-tab-header-new-tab basalt-no-drag-region sat-type-compact",
  );
  button.replaceChildren(
    createIconSvg("plus", { size: 16, stroke: 2 }) ?? document.createDocumentFragment(),
  );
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
    "workspace-tab-overflow-button workspace-tab-header-tab-list basalt-no-drag-region sat-type-compact",
  );
  button.replaceChildren(
    createIconSvg("chevron-down", { size: 14, stroke: 1.75 }) ?? document.createDocumentFragment(),
  );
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

export function captureTabRects(
  containerEl: HTMLElement,
): Map<string, DOMRect> {
  const rects = new Map<string, DOMRect>();
  for (const child of Array.from(containerEl.children)) {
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
  containerEl: HTMLElement,
  prevRects: Map<string, DOMRect>,
): void {
  if (prevRects.size === 0) return;
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }
  for (const child of Array.from(containerEl.children)) {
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

function runAfterPaint(callback: () => void): void {
  if (typeof requestAnimationFrame !== "function") {
    setTimeout(callback, 0);
    return;
  }
  requestAnimationFrame(() => requestAnimationFrame(callback));
}

/** Coalesce overflow-badge rect reads to after the tab strip paints. */
export class TabOverflowScheduler {
  private scheduled = false;
  private generation = 0;

  constructor(private readonly update: () => void) {}

  schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    const generation = ++this.generation;
    runAfterPaint(() => {
      if (generation !== this.generation) return;
      this.scheduled = false;
      this.update();
    });
  }

  cancel(): void {
    this.generation += 1;
    this.scheduled = false;
  }
}

export function updateTabOverflowBadge(
  containerEl: HTMLElement,
  tabEls: readonly HTMLElement[],
  overflowButtonEl: HTMLElement | null,
  badgeEl: HTMLElement | null,
  inSidedock: boolean,
): void {
  if (!badgeEl || !overflowButtonEl) return;
  const containerRect = containerEl.getBoundingClientRect();
  if (containerRect.width <= 0) {
    badgeEl.hidden = true;
    if (inSidedock) overflowButtonEl.hidden = true;
    return;
  }
  const style = getComputedStyle(containerEl);
  const padRight = Number.parseFloat(style.paddingRight) || 0;
  const rightLimit = containerRect.right - padRight - (inSidedock ? 28 : 64);
  let hiddenCount = 0;
  for (const tabEl of tabEls) {
    if (inSidedock) tabEl.hidden = false;
    const rect = tabEl.getBoundingClientRect();
    if (rect.width > 0 && rect.right > rightLimit) {
      hiddenCount += 1;
      if (inSidedock) tabEl.hidden = true;
    }
  }
  badgeEl.textContent = hiddenCount > 0 ? String(hiddenCount) : "";
  badgeEl.hidden = hiddenCount === 0;
  overflowButtonEl.hidden =
    tabEls.length === 0 || (inSidedock && hiddenCount === 0);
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
  leaves: readonly WorkspaceLeaf[];
  currentTab: number;
  stacked: boolean;
  inSidedock: boolean;
  onSelectLeaf: (index: number) => void;
  onPaneAction: (
    action: "split-right" | "split-down" | "toggle-stacked" | "close-all-tabs",
  ) => void;
  onCloseMenu: () => void;
}

function overflowEntry(
  label: string,
  icon: IconName | null,
  leafId: string | null,
): HTMLButtonElement {
  const item = createDomElement(
    "button",
    "workspace-tab-overflow-item sat-type-compact",
  );
  if (icon) {
    const iconEl = createDomElement("span", "workspace-tab-overflow-icon");
    iconEl.replaceChildren(
      createIconSvg(icon, { size: 14, stroke: 1.75 }) ?? document.createDocumentFragment(),
    );
    iconEl.setAttribute("aria-hidden", "true");
    item.append(iconEl);
  }
  const text = createDomElement("span", "workspace-tab-overflow-label", label);
  item.append(text);
  item.type = "button";
  item.setAttribute("role", "menuitem");
  item.setAttribute("aria-label", label);
  if (leafId) item.dataset.leafId = leafId;
  return item;
}

export function buildOverflowMenuItems(options: OverflowMenuOptions): void {
  const {
    menuEl,
    leaves,
    currentTab,
    stacked,
    inSidedock,
    onSelectLeaf,
    onPaneAction,
    onCloseMenu,
  } = options;
  menuEl.replaceChildren();
  const hiddenLeafIds = new Set(
    inSidedock
      ? leaves.filter((leaf) => leaf.tabHeaderEl.hidden).map((leaf) => leaf.id)
      : [],
  );
  leaves.forEach((leaf, index) => {
    if (inSidedock && hiddenLeafIds.size > 0 && !hiddenLeafIds.has(leaf.id)) {
      return;
    }
    const item = overflowEntry(leaf.getTitle(), leaf.getIcon(), leaf.id);
    if (index === currentTab) item.classList.add("mod-active");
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
    const item = overflowEntry(label, null, null);
    if (action === "toggle-stacked" && stacked) item.classList.add("mod-active");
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
  /** Called once the menu is in the DOM (extension hooks ride this). */
  onOpened?: (menuEl: HTMLElement) => void;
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
  options.onOpened?.(menu);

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
