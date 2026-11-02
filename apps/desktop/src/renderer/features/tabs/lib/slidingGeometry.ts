export const STACKED_SPINE_WIDTH = 40;
export const STACKED_MIN_PANE_WIDTH = 300;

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
/** Resolve the spine and content pane elements for a given tabId. */
export function findSpineAndPane(
  container: HTMLElement,
  tabId: string,
): { spine: HTMLElement | null; pane: HTMLElement | null } {
  let spine: HTMLElement | null = null;
  let pane: HTMLElement | null = null;

  try {
    const escaped =
      typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? CSS.escape(tabId)
        : tabId.replace(/["\\]/g, "\\$&");

    spine = container.querySelector<HTMLElement>(
      `[data-stacked-tab-id="${escaped}"]:not([data-stacked-pane]), .sat-stacked-spine[data-stacked-tab-id="${escaped}"]`,
    );
    pane = container.querySelector<HTMLElement>(
      `[data-stacked-tab-id="${escaped}"][data-stacked-pane], .sat-stacked-leaf[data-stacked-tab-id="${escaped}"]`,
    );
  } catch {
    // If selector throws on unusual characters, fall through to attribute iteration
  }

  if (!spine || !pane) {
    const children = container.querySelectorAll<HTMLElement>("[data-stacked-tab-id]");
    for (let i = 0; i < children.length; i++) {
      const el = children[i];
      if (el.getAttribute("data-stacked-tab-id") === tabId) {
        if (el.hasAttribute("data-stacked-pane") || el.classList.contains("sat-stacked-leaf")) {
          if (!pane) pane = el;
        } else {
          if (!spine) spine = el;
        }
      }
    }
  }

  return { spine, pane };
}

/**
 * Calculate the sticky positions, widths, and active flags for all stacked
 * spines and content panes (Obsidian updateSlidingTabs reference parity).
 */
export function computeStackedLayout(
  tabCount: number,
  spineWidths: number[],
  containerWidth: number,
  activeIndex: number,
): StackedGroupLayout {
  const totalSpineWidth = spineWidths.reduce((sum, w) => sum + w, 0);
  const availablePaneWidth = Math.max(
    STACKED_MIN_PANE_WIDTH,
    containerWidth - totalSpineWidth,
  );
  const minPaneWidth = tabCount > 0 ? availablePaneWidth / tabCount : availablePaneWidth;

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

  return {
    availablePaneWidth,
    minPaneWidth,
    spines,
    panes,
  };
}

/**
 * Determine which panes are culled (is-hidden) based on scroll boundaries
 * (Obsidian onContainerScroll reference parity: d <= scrollLeft || p >= scrollRight).
 * The active tab is NEVER culled.
 */
export function computeCullingStates(
  spineWidths: number[],
  paneWidths: number[],
  scrollLeft: number,
  clientWidth: number,
  activeIndex: number,
): boolean[] {
  const tabCount = spineWidths.length;
  const isHidden: boolean[] = [];
  const scrollRight = scrollLeft + clientWidth;
  let cumulativeOffset = 0;

  for (let s = 0; s < tabCount; s++) {
    const spineWidth = spineWidths[s] || STACKED_SPINE_WIDTH;
    const paneWidth = paneWidths[s];
    const paneStart = cumulativeOffset + spineWidth;
    const paneEnd = paneStart + paneWidth;
    cumulativeOffset = paneEnd;

    const isCurrent = s === activeIndex;
    isHidden[s] = !isCurrent && (paneEnd <= scrollLeft || paneStart >= scrollRight);
  }

  return isHidden;
}

/**
 * Calculate the scroll destination required to bring the target stacked tab into view
 * (Obsidian scrollIntoView reference parity: u / h boundary calculation).
 */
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
      if (s < targetIndex) {
        offsetUpToTarget += paneWidths[s];
      }
    } else {
      rightSpineAccum += spineW;
    }
  }

  const targetPaneWidth = paneWidths[targetIndex];
  const minScroll = offsetUpToTarget - leftSpineAccum; // u in reference
  const maxScroll =
    offsetUpToTarget + targetPaneWidth - clientWidth + rightSpineAccum; // h in reference

  if (scrollLeft < maxScroll) {
    return maxScroll;
  }
  if (scrollLeft > minScroll) {
    return minScroll;
  }
  return null;
}

/** Apply sticky layout positions and dimensions directly to DOM elements. */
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

/** Apply is-hidden classes to pane elements based on culling flags. */
export function applyCullingToDOM(
  panes: HTMLElement[],
  isHidden: boolean[],
): void {
  for (let i = 0; i < panes.length; i++) {
    panes[i].classList.toggle("is-hidden", Boolean(isHidden[i]));
  }
}
