export const STACKED_SPINE_WIDTH = 40;
export const STACKED_MIN_PANE_WIDTH = 300;
export const STACKED_DEFAULT_MAX_PANE_WIDTH = 700;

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

export function computeStackedLayout(
  tabCount: number,
  spineWidths: number[],
  containerWidth: number,
  activeIndex: number,
  maxPaneWidth: number = STACKED_DEFAULT_MAX_PANE_WIDTH,
): StackedGroupLayout {
  const totalSpineWidth = spineWidths.reduce((sum, w) => sum + w, 0);
  const availablePaneWidth = Math.min(
    maxPaneWidth,
    Math.max(STACKED_MIN_PANE_WIDTH, containerWidth - totalSpineWidth),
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

export function computeCullingStates(
  spineWidths: number[],
  paneWidths: number[],
  scrollLeft: number,
  clientWidth: number,
  activeIndex: number,
): boolean[] {
  const isHidden: boolean[] = [];
  const scrollRight = scrollLeft + clientWidth;
  let cumulativeOffset = 0;
  for (let s = 0; s < spineWidths.length; s++) {
    const spineWidth = spineWidths[s] || STACKED_SPINE_WIDTH;
    const paneWidth = paneWidths[s] ?? STACKED_MIN_PANE_WIDTH;
    const paneStart = cumulativeOffset + spineWidth;
    const paneEnd = paneStart + paneWidth;
    cumulativeOffset = paneEnd;
    const isCurrent = s === activeIndex;
    isHidden[s] =
      !isCurrent && (paneEnd <= scrollLeft || paneStart >= scrollRight);
  }
  return isHidden;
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
  const defaultPaneW = Math.min(
    STACKED_DEFAULT_MAX_PANE_WIDTH,
    Math.max(
      STACKED_MIN_PANE_WIDTH,
      clientWidth - spines.length * STACKED_SPINE_WIDTH,
    ),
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
    panes[i]?.classList.toggle("is-hidden", Boolean(hidden[i]));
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
  const defaultPaneW = Math.min(
    STACKED_DEFAULT_MAX_PANE_WIDTH,
    Math.max(
      STACKED_MIN_PANE_WIDTH,
      clientWidth - spines.length * STACKED_SPINE_WIDTH,
    ),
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
    bodyEl.scrollTo({ left: target, behavior: smooth ? "smooth" : "auto" });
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
    pane.classList.remove("is-hidden");
  }
}
