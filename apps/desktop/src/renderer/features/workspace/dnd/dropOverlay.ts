import type { WorkspaceLeaf } from "../core/WorkspaceLeaf";
import { createDomElement } from "../core/WorkspaceItem";
import {
  type DropRect,
  type DropSide,
  type DropTarget,
} from "./hitTest";

export interface DropOverlayOptions {
  host?: HTMLElement;
}

/**
 * Geometry is written as `translate(x, y)` + width/height on an element
 * pinned at `left:0; top:0` (Obsidian's scheme): a move is a compositor
 * transform instead of a left/top layout write, and the CSS transition on
 * those three properties morphs the box between targets.
 */
function applyRect(el: HTMLElement, rect: DropRect): void {
  const style = el.style;
  const transform = `translate(${rect.x}px, ${rect.y}px)`;
  const width = `${rect.width}px`;
  const height = `${rect.height}px`;
  if (style.transform !== transform) style.transform = transform;
  if (style.width !== width) style.width = width;
  if (style.height !== height) style.height = height;
}

const ENTRANCE_MS = 100;
const GHOST_TITLE_MAX = 60;

/**
 * The pane's full rect: the drop zone and its complement tile the pane, so
 * their union is the pane without a layout read during the move.
 */
function unionRect(a: DropRect, b: DropRect): DropRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/**
 * Slide a freshly inserted element from `from` to its already-written rect.
 * Uses the Web Animations API so no forced reflow is needed to give a CSS
 * transition a starting style; a no-op where WAAPI is unavailable (tests).
 */
function animateFrom(el: HTMLElement, from: DropRect, to: DropRect): void {
  if (typeof el.animate !== "function") return;
  const frame = (r: DropRect): Keyframe => ({
    transform: `translate(${r.x}px, ${r.y}px)`,
    width: `${r.width}px`,
    height: `${r.height}px`,
  });
  el.animate([frame(from), frame(to)], {
    duration: ENTRANCE_MS,
    easing: "ease-in-out",
  });
}

function truncateTitle(title: string): string {
  return title.length > GHOST_TITLE_MAX
    ? `${title.slice(0, GHOST_TITLE_MAX - 1)}…`
    : title;
}

function targetKey(target: DropTarget): string {
  const r = target.overlayRect;
  const c = target.complementRect;
  return [
    target.kind,
    target.direction,
    target.side,
    target.pill ? "pill" : "",
    target.tabs?.id ?? "",
    r.x, r.y, r.width, r.height,
    c ? `${c.x},${c.y},${c.width},${c.height}` : "",
  ].join("|");
}

/**
 * Preview shell: the container carries the pane's semantic context
 * (`.mod-root` or `.mod-sidedock`) so descendant pane rules style the clone,
 * while the fixed overlay element owns the split-complement geometry. The
 * cloned pane sits inside the overlay rather than directly under a synthetic
 * `.workspace-split`, so its position does not depend on stylesheet order or
 * on geometry rules matching a synthetic ancestor.
 */
function buildFakeTargetContainer(side: DropSide): {
  root: HTMLElement;
  overlay: HTMLElement;
} {
  const root = createDomElement("div", "workspace-fake-target-container");
  root.classList.add(side === "main" ? "mod-root" : "mod-sidedock");
  if (side !== "main") root.classList.add("is-in-sidebar");
  const overlay = createDomElement("div", "workspace-fake-target-overlay");
  overlay.classList.toggle("is-in-sidebar", side !== "main");
  overlay.setAttribute("aria-hidden", "true");
  overlay.setAttribute("inert", "");
  root.append(overlay);
  return { root, overlay };
}

/** Drop identity attributes so probes and queries point at the real leaf. */
function stripCloneIdentity(clone: HTMLElement): void {
  const strip = (node: HTMLElement): void => {
    node.removeAttribute("id");
    node.removeAttribute("data-leaf-id");
    node.removeAttribute("data-workspace-item-id");
  };
  strip(clone);
  clone
    .querySelectorAll<HTMLElement>(
      "[id], [data-leaf-id], [data-workspace-item-id]",
    )
    .forEach(strip);
}

/**
 * Drag shield plus the single morphing drop overlay and the fake-target
 * clone. One overlay element moves between the tab pill and the split
 * box; during an edge split a clone of the target pane occupies the
 * complement rectangle (the real pane sits at opacity 0), so the user
 * keeps seeing the pane's real content next to the drop zone. The clone
 * is built once per pane entry; moves within the same pane only rewrite
 * its rect, and an unchanged target writes nothing to the DOM.
 */
export class DropOverlay {
  readonly host: HTMLElement;
  readonly shieldEl: HTMLElement;
  readonly overlayEl: HTMLElement;
  /** Positioned preview element carrying the split complement geometry. */
  fakeTargetEl: HTMLElement | null = null;
  /** Preview shell holding the positioned overlay while it is shown. */
  fakeTargetContainerEl: HTMLElement | null = null;
  /** Cursor-following chip naming the dragged tab (Obsidian's drag ghost). */
  ghostEl: HTMLElement | null = null;

  private hiddenPaneEl: HTMLElement | null = null;
  private hiddenOpacity = "";
  private lastTargetKey = "";

  constructor(options: DropOverlayOptions = {}) {
    this.host = options.host ?? document.body;
    this.shieldEl = createDomElement("div", "workspace-drag-shield");
    this.shieldEl.setAttribute("aria-hidden", "true");
    this.overlayEl = createDomElement("div", "workspace-drop-overlay");
    this.overlayEl.setAttribute("aria-hidden", "true");
  }

  get isVisible(): boolean {
    return this.overlayEl.isConnected;
  }

  get hasShield(): boolean {
    return this.shieldEl.isConnected;
  }

  showShield(): void {
    if (!this.shieldEl.isConnected) this.host.append(this.shieldEl);
  }

  /**
   * Create the drag chip once per gesture and follow the pointer with a
   * transform-only write (no layout on move).
   */
  showGhost(leaf: WorkspaceLeaf, x: number, y: number): void {
    if (!this.ghostEl) {
      const ghost = createDomElement("div", "workspace-drag-ghost");
      ghost.setAttribute("aria-hidden", "true");
      const icon = createDomElement("span", "workspace-drag-ghost-icon");
      const tabIcon = leaf.tabHeaderEl.querySelector(
        ".workspace-tab-header-inner-icon",
      );
      if (tabIcon) {
        icon.replaceChildren(
          ...Array.from(tabIcon.childNodes).map((node) => node.cloneNode(true)),
        );
      }
      const title = createDomElement(
        "span",
        "workspace-drag-ghost-title sat-type-compact",
      );
      title.textContent = truncateTitle(leaf.getTitle());
      ghost.append(icon, title);
      this.ghostEl = ghost;
    }
    if (!this.ghostEl.isConnected) this.host.append(this.ghostEl);
    this.moveGhost(x, y);
  }

  moveGhost(x: number, y: number): void {
    if (!this.ghostEl) return;
    this.ghostEl.style.transform = `translate(${x}px, ${y}px)`;
  }

  hideGhost(): void {
    this.ghostEl?.remove();
    this.ghostEl = null;
  }

  setTarget(target: DropTarget | null): void {
    if (!target) {
      this.hideTarget();
      return;
    }
    const key = targetKey(target);
    if (key === this.lastTargetKey && this.overlayEl.isConnected) return;
    this.lastTargetKey = key;
    this.showShield();
    if (!this.overlayEl.isConnected) this.host.append(this.overlayEl);
    applyRect(this.overlayEl, target.overlayRect);
    this.overlayEl.classList.toggle("mod-pill", target.pill);
    this.overlayEl.dataset.dropKind = target.kind;
    this.overlayEl.dataset.dropDirection = target.direction;
    this.overlayEl.dataset.dropSide = target.side;
    if (target.kind === "split" && target.complementRect) {
      this.showFakeTarget(target);
    } else {
      this.clearFakeTarget();
    }
  }

  hideTarget(): void {
    this.lastTargetKey = "";
    this.overlayEl.remove();
    this.clearFakeTarget();
  }

  clear(): void {
    this.hideTarget();
    this.hideGhost();
    this.shieldEl.remove();
  }

  dispose(): void {
    this.clear();
  }

  private showFakeTarget(target: DropTarget): void {
    const paneEl = target.tabs?.containerEl ?? null;
    const complement = target.complementRect;
    if (!paneEl || !complement) {
      this.clearFakeTarget();
      return;
    }
    if (
      this.fakeTargetEl &&
      this.fakeTargetContainerEl &&
      this.hiddenPaneEl === paneEl
    ) {
      applyRect(this.fakeTargetEl, complement);
      return;
    }
    this.clearFakeTarget();
    const clone = paneEl.cloneNode(true) as HTMLElement;
    stripCloneIdentity(clone);
    clone.setAttribute("aria-hidden", "true");
    clone.querySelectorAll("iframe").forEach((frame) => {
      const placeholder = createDomElement(
        "div",
        "workspace-fake-target-placeholder",
      );
      frame.replaceWith(placeholder);
    });
    this.hiddenOpacity = paneEl.style.opacity;
    this.hiddenPaneEl = paneEl;
    paneEl.style.opacity = "0";
    const { root, overlay } = buildFakeTargetContainer(target.side);
    overlay.append(clone);
    applyRect(overlay, complement);
    this.host.append(root);
    // Shrink from the full pane into the complement: the pane appears to
    // make room for the incoming tab instead of popping into place.
    const paneRect = unionRect(target.overlayRect, complement);
    animateFrom(overlay, paneRect, complement);
    this.fakeTargetEl = overlay;
    this.fakeTargetContainerEl = root;
  }

  private clearFakeTarget(): void {
    if (this.fakeTargetContainerEl) {
      this.fakeTargetContainerEl.remove();
      this.fakeTargetContainerEl = null;
    }
    if (this.fakeTargetEl) {
      this.fakeTargetEl.remove();
      this.fakeTargetEl = null;
    }
    if (this.hiddenPaneEl) {
      this.hiddenPaneEl.style.opacity = this.hiddenOpacity;
      this.hiddenPaneEl = null;
      this.hiddenOpacity = "";
    }
  }
}
