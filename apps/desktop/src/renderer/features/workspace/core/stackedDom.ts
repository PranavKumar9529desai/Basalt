import { glyphSvg } from "@workspace/ui/components/icons";
import type { DisposableStore } from "@workspace/utils";
import { createDomElement } from "./WorkspaceItem";
import type { WorkspaceLeaf } from "./WorkspaceLeaf";
import { glyphForViewType } from "./tabMenus";
import {
  STACKED_MIN_PANE_WIDTH,
  STACKED_SPINE_WIDTH,
  applyStackedLayoutToDOM,
  computeCullingStates,
  computeScrollTarget,
  computeStackedLayout,
} from "./slidingGeometry";

export function createStackedSpine(options: {
  leaf: WorkspaceLeaf;
  index: number;
  active: boolean;
  isProxy?: boolean;
  store: DisposableStore;
  onSelect: (index: number) => void;
  onClose: (leaf: WorkspaceLeaf) => void;
  onWheel: (event: WheelEvent) => void;
}): HTMLElement {
  const { leaf, index, active, isProxy = false, store, onSelect, onClose, onWheel } = options;
  const spine = createDomElement(
    "div",
    [
      "workspace-stacked-spine",
      "sat-stacked-spine",
      active ? "is-active" : "",
      isProxy ? "mod-spine-proxy" : "",
    ]
      .filter(Boolean)
      .join(" "),
  );
  spine.setAttribute("role", "tab");
  spine.tabIndex = active ? 0 : -1;
  spine.setAttribute("aria-selected", String(active));
  spine.setAttribute("aria-label", leaf.getTitle());
  spine.dataset.stackedTabId = leaf.id;
  spine.dataset.leafId = leaf.id;
  spine.dataset.active = String(active);
  leaf.tabHeaderEl = spine as unknown as HTMLButtonElement;

  const closeBtn = createDomElement(
    "button",
    "workspace-stacked-spine-close sat-type-compact",
  );
  closeBtn.type = "button";
  closeBtn.innerHTML = glyphSvg("x", 14, 1.75);
  closeBtn.setAttribute("aria-label", `Close ${leaf.getTitle()}`);
  store.addEventListener(closeBtn, "click", (e) => {
    e.stopPropagation();
    onClose(leaf);
  });
  store.addEventListener(closeBtn, "pointerdown", (e) => e.stopPropagation());

  const glyph = createDomElement("div", "workspace-stacked-spine-glyph");
  glyph.innerHTML = glyphSvg(glyphForViewType(leaf.viewType), 16, 2);
  glyph.setAttribute("aria-hidden", "true");

  const titleWrap = createDomElement("div", "workspace-stacked-spine-title-wrap");
  const title = createDomElement(
    "span",
    "workspace-stacked-spine-title sat-type-body",
    leaf.getTitle(),
  );
  titleWrap.append(title);

  spine.append(closeBtn, glyph, titleWrap);
  store.addEventListener(spine, "click", () => onSelect(index));
  store.addEventListener(spine, "keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      onSelect(index);
    }
  });
  store.addEventListener(spine, "wheel", (event) => onWheel(event as WheelEvent));
  return spine;
}

export function buildStackedSpines(options: {
  leaves: readonly WorkspaceLeaf[];
  currentTab: number;
  bodyEl: HTMLElement;
  store: DisposableStore;
  onSelect: (index: number) => void;
  onClose: (leaf: WorkspaceLeaf) => void;
}): { spines: HTMLElement[]; nodes: HTMLElement[] } {
  const { leaves, currentTab, bodyEl, store, onSelect, onClose } = options;
  const spines: HTMLElement[] = [];
  const nodes: HTMLElement[] = [];
  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      bodyEl.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  };
  leaves.forEach((leaf, index) => {
    const spine = createStackedSpine({
      leaf,
      index,
      active: index === currentTab,
      isProxy: Math.abs(index - currentTab) > 1,
      store,
      onSelect,
      onClose,
      onWheel,
    });
    spines.push(spine);
    nodes.push(spine, leaf.containerEl);
  });
  return { spines, nodes };
}

export function updateStackedSpineActive(
  spines: readonly HTMLElement[],
  currentTab: number,
): void {
  spines.forEach((spine, idx) => {
    const isActive = idx === currentTab;
    const isProxy = Math.abs(idx - currentTab) > 1;
    spine.classList.toggle("is-active", isActive);
    spine.classList.toggle("mod-spine-proxy", isProxy);
    spine.dataset.active = String(isActive);
    spine.setAttribute("aria-selected", String(isActive));
    spine.tabIndex = isActive ? 0 : -1;
  });
}

export function syncStackedGeometry(
  bodyEl: HTMLElement,
  spines: HTMLElement[],
  panes: HTMLElement[],
  activeIndex: number,
): void {
  if (spines.length === 0) return;
  const containerWidth = bodyEl.clientWidth || 800;
  const spineWidths = spines.map((s) => s.offsetWidth || STACKED_SPINE_WIDTH);
  const layout = computeStackedLayout(
    spines.length,
    spineWidths,
    containerWidth,
    activeIndex,
  );
  bodyEl.style.setProperty(
    "--sat-tab-stacked-pane-width",
    `${layout.availablePaneWidth}px`,
  );
  applyStackedLayoutToDOM(spines, panes, layout);
  updateStackedCulling(bodyEl, spines, panes, activeIndex);
}

export function updateStackedCulling(
  bodyEl: HTMLElement,
  spines: HTMLElement[],
  panes: HTMLElement[],
  activeIndex: number,
): void {
  if (spines.length === 0) return;
  const clientWidth = bodyEl.clientWidth || 800;
  const spineWidths = spines.map((s) => s.offsetWidth || STACKED_SPINE_WIDTH);
  const defaultPaneW = Math.max(
    STACKED_MIN_PANE_WIDTH,
    clientWidth - spines.length * STACKED_SPINE_WIDTH,
  );
  const paneWidths = panes.map((p) => p.offsetWidth || defaultPaneW);
  const hidden = computeCullingStates(
    spineWidths,
    paneWidths,
    bodyEl.scrollLeft,
    clientWidth,
    activeIndex,
  );
  for (let i = 0; i < panes.length; i++) {
    panes[i].classList.toggle("is-hidden", Boolean(hidden[i]));
  }
}

export function scrollStackedTabIntoView(
  bodyEl: HTMLElement,
  spines: HTMLElement[],
  panes: HTMLElement[],
  targetIndex: number,
  smooth = true,
): void {
  if (spines.length === 0) return;
  const clientWidth = bodyEl.clientWidth || 800;
  const spineWidths = spines.map((s) => s.offsetWidth || STACKED_SPINE_WIDTH);
  const defaultPaneW = Math.max(
    STACKED_MIN_PANE_WIDTH,
    clientWidth - spines.length * STACKED_SPINE_WIDTH,
  );
  const paneWidths = panes.map((p) => p.offsetWidth || defaultPaneW);
  const target = computeScrollTarget(
    spineWidths,
    paneWidths,
    targetIndex,
    bodyEl.scrollLeft,
    clientWidth,
  );
  if (target !== null && typeof bodyEl.scrollTo === "function") {
    bodyEl.scrollTo({
      left: target,
      behavior: smooth ? "smooth" : "auto",
    });
  }
}
