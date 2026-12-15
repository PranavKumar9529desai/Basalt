import { createDomElement } from "../core/WorkspaceItem";
import type { DropRect, DropTarget } from "./hitTest";

export interface DropOverlayOptions {
  host?: HTMLElement;
}

function applyRect(el: HTMLElement, rect: DropRect): void {
  const style = el.style;
  const left = `${rect.x}px`;
  const top = `${rect.y}px`;
  const width = `${rect.width}px`;
  const height = `${rect.height}px`;
  if (style.left !== left) style.left = left;
  if (style.top !== top) style.top = top;
  if (style.width !== width) style.width = width;
  if (style.height !== height) style.height = height;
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
 * Drag shield plus the single morphing drop overlay and a skeleton
 * fake-target. The skeleton is one lightweight element built once and
 * reused for every split preview: no pane clone, no descendant queries,
 * no forced reflow. While it shows, the real pane sits at opacity 0.
 * `setTarget` with an unchanged target writes nothing to the DOM.
 */
export class DropOverlay {
  readonly host: HTMLElement;
  readonly shieldEl: HTMLElement;
  readonly overlayEl: HTMLElement;
  /** The skeleton element while a split target is shown, else null. */
  fakeTargetEl: HTMLElement | null = null;

  private readonly skeletonEl: HTMLElement;
  private hiddenPaneEl: HTMLElement | null = null;
  private hiddenOpacity = "";
  private lastTargetKey = "";

  constructor(options: DropOverlayOptions = {}) {
    this.host = options.host ?? document.body;
    this.shieldEl = createDomElement("div", "workspace-drag-shield");
    this.shieldEl.setAttribute("aria-hidden", "true");
    this.overlayEl = createDomElement("div", "workspace-drop-overlay");
    this.overlayEl.setAttribute("aria-hidden", "true");
    // Built once, reused for every pane: a header bar over a body block.
    this.skeletonEl = createDomElement(
      "div",
      "workspace-fake-target-overlay workspace-fake-target-skeleton",
    );
    this.skeletonEl.setAttribute("aria-hidden", "true");
    this.skeletonEl.append(
      createDomElement("div", "workspace-fake-target-skeleton-header"),
      createDomElement("div", "workspace-fake-target-placeholder"),
    );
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
    if (this.hiddenPaneEl !== paneEl) {
      this.restoreHiddenPane();
      this.hiddenOpacity = paneEl.style.opacity;
      this.hiddenPaneEl = paneEl;
      paneEl.style.opacity = "0";
    }
    if (!this.skeletonEl.isConnected) this.host.append(this.skeletonEl);
    applyRect(this.skeletonEl, complement);
    this.fakeTargetEl = this.skeletonEl;
  }

  private restoreHiddenPane(): void {
    if (this.hiddenPaneEl) {
      this.hiddenPaneEl.style.opacity = this.hiddenOpacity;
      this.hiddenPaneEl = null;
      this.hiddenOpacity = "";
    }
  }

  private clearFakeTarget(): void {
    this.skeletonEl.remove();
    this.fakeTargetEl = null;
    this.restoreHiddenPane();
  }
}
