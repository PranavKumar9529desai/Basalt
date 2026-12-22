export const STACKED_SPINE_WIDTH = 40;
export const STACKED_MIN_PANE_WIDTH = 300;
/** Preferred pane width while the stack overflows and scrolls horizontally. */
export const STACKED_PREFERRED_PANE_WIDTH = 700;

export interface SpineLayout {
  left: number;
  right: number;
  width: number;
  isActive: boolean;
}

export interface PaneLayout {
  left: number;
  width: number;
  minWidth: number;
  maxWidth: number;
}

export interface StackedGroupLayout {
  availablePaneWidth: number;
  minPaneWidth: number;
  spines: SpineLayout[];
  panes: PaneLayout[];
}

export interface StackedGeometryCache {
  spineWidths: number[];
  paneWidths: number[];
  clientWidth: number;
}

export function computeAvailablePaneWidth(
  tabCount: number,
  spineWidths: number[],
  containerWidth: number,
  preferredPaneWidth: number = STACKED_PREFERRED_PANE_WIDTH,
): number {
  const totalSpineWidth = spineWidths.reduce((sum, w) => sum + w, 0);
  const scrollingPaneWidth = Math.min(
    preferredPaneWidth,
    Math.max(STACKED_MIN_PANE_WIDTH, containerWidth - totalSpineWidth),
  );
  if (tabCount <= 0) return scrollingPaneWidth;
  // If every pane fits at the preferred width, share the spare track width
  // instead of leaving dead space; otherwise keep the preferred width and scroll.
  const fittedPaneWidth = (containerWidth - totalSpineWidth) / tabCount;
  return Math.max(scrollingPaneWidth, fittedPaneWidth);
}

export function computeStackedLayout(
  tabCount: number,
  spineWidths: number[],
  containerWidth: number,
  activeIndex: number,
  preferredPaneWidth: number = STACKED_PREFERRED_PANE_WIDTH,
): StackedGroupLayout {
  const totalSpineWidth = spineWidths.reduce((sum, w) => sum + w, 0);
  const availablePaneWidth = computeAvailablePaneWidth(
    tabCount,
    spineWidths,
    containerWidth,
    preferredPaneWidth,
  );
  const minPaneWidth =
    tabCount > 0 ? availablePaneWidth / tabCount : availablePaneWidth;

  const spines: SpineLayout[] = [];
  const panes: PaneLayout[] = [];
  let leftOffset = 0;
  let rightOffset = totalSpineWidth;

  for (let i = 0; i < tabCount; i++) {
    const spineWidth = spineWidths[i] || STACKED_SPINE_WIDTH;
    const spineLeft = leftOffset;
    leftOffset += spineWidth;
    rightOffset -= spineWidth;
    spines.push({
      left: spineLeft,
      right: rightOffset,
      width: spineWidth,
      isActive: i === activeIndex,
    });
    panes.push({
      left: leftOffset,
      width: availablePaneWidth,
      minWidth: minPaneWidth,
      maxWidth: availablePaneWidth,
    });
  }

  return { availablePaneWidth, minPaneWidth, spines, panes };
}

export function computeScrollTarget(
  spineWidths: number[],
  paneWidths: number[],
  targetIndex: number,
  scrollLeft: number,
  clientWidth: number,
): number | null {
  const tabCount = spineWidths.length;
  if (targetIndex < 0 || targetIndex >= tabCount) return null;

  let leftSpineAccum = 0;
  let rightSpineAccum = 0;
  let offsetUpToTarget = 0;

  for (let s = 0; s < tabCount; s++) {
    const spineW = spineWidths[s] || STACKED_SPINE_WIDTH;
    if (s <= targetIndex) {
      leftSpineAccum += spineW;
      offsetUpToTarget += spineW;
      if (s < targetIndex) offsetUpToTarget += paneWidths[s] ?? STACKED_MIN_PANE_WIDTH;
    } else {
      rightSpineAccum += spineW;
    }
  }

  const targetPaneWidth = paneWidths[targetIndex] ?? STACKED_MIN_PANE_WIDTH;
  const minScroll = offsetUpToTarget - leftSpineAccum;
  const maxScroll =
    offsetUpToTarget + targetPaneWidth - clientWidth + rightSpineAccum;

  if (scrollLeft < maxScroll) return maxScroll;
  if (scrollLeft > minScroll) return minScroll;
  return null;
}

export function applyStackedLayoutToDOM(
  spines: HTMLElement[],
  panes: HTMLElement[],
  layout: StackedGroupLayout,
): void {
  for (let i = 0; i < layout.spines.length; i++) {
    const spine = spines[i];
    const sLayout = layout.spines[i];
    if (spine && sLayout) {
      spine.style.position = "sticky";
      spine.style.left = `${sLayout.left}px`;
      spine.style.right = `${sLayout.right}px`;
      spine.style.width = `${STACKED_SPINE_WIDTH}px`;
      spine.style.minWidth = `${STACKED_SPINE_WIDTH}px`;
      spine.style.maxWidth = `${STACKED_SPINE_WIDTH}px`;
      spine.style.flex = "0 0 auto";
      spine.classList.toggle("is-active", sLayout.isActive);
      spine.setAttribute("data-active", String(sLayout.isActive));
    }

    const pane = panes[i];
    const pLayout = layout.panes[i];
    if (pane && pLayout) {
      pane.style.position = "sticky";
      pane.style.left = `${pLayout.left}px`;
      pane.style.minWidth = `${pLayout.minWidth}px`;
      pane.style.maxWidth = `${pLayout.maxWidth}px`;
      pane.style.width = `${pLayout.width}px`;
      pane.style.flex = "0 0 auto";
    }
  }
}

export function syncStackedGeometry(
  bodyEl: HTMLElement,
  spines: HTMLElement[],
  panes: HTMLElement[],
  activeIndex: number,
): StackedGeometryCache {
  if (spines.length === 0) {
    return { spineWidths: [], paneWidths: [], clientWidth: 0 };
  }
  const containerWidth = bodyEl.clientWidth || 800;
  const spineWidths = spines.map(() => STACKED_SPINE_WIDTH);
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
  return {
    spineWidths,
    paneWidths: layout.panes.map((pane) => pane.width),
    clientWidth: containerWidth,
  };
}

export function scrollStackedTabIntoView(
  bodyEl: HTMLElement,
  geometry: StackedGeometryCache | null,
  targetIndex: number,
  smooth = true,
): void {
  if (!geometry || geometry.spineWidths.length === 0) return;
  const clientWidth = geometry.clientWidth || bodyEl.clientWidth || 800;
  const target = computeScrollTarget(
    geometry.spineWidths,
    geometry.paneWidths,
    targetIndex,
    bodyEl.scrollLeft,
    clientWidth,
  );
  if (target !== null && typeof bodyEl.scrollTo === "function") {
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bodyEl.scrollTo({
      left: target,
      behavior: smooth && !reduced ? "smooth" : "auto",
    });
  }
}

export function clearStackedStylesFromDOM(
  panes: HTMLElement[],
  spines: HTMLElement[] = [],
): void {
  for (const spine of spines) {
    spine.style.position = "";
    spine.style.left = "";
    spine.style.right = "";
    spine.style.minWidth = "";
    spine.style.maxWidth = "";
    spine.style.width = "";
    spine.style.flex = "";
    spine.classList.remove("is-active", "workspace-stacked-spine");
  }
  for (const pane of panes) {
    pane.style.position = "";
    pane.style.left = "";
    pane.style.minWidth = "";
    pane.style.maxWidth = "";
    pane.style.width = "";
    pane.style.flex = "";
  }
}
