import { createDomElement } from "../core/WorkspaceItem";
import { rectOf, type DropRect, type DropTarget } from "./hitTest";

export interface DropOverlayOptions {
  host?: HTMLElement;
}

function applyRect(el: HTMLElement, rect: DropRect): void {
  el.style.left = `${rect.x}px`;
  el.style.top = `${rect.y}px`;
  el.style.width = `${rect.width}px`;
  el.style.height = `${rect.height}px`;
}

/**
 * Drag shield plus the single morphing drop overlay and the fake-target
 * clone. One overlay element moves between the tab pill and the split
 * box; the clone occupies the complement rectangle during edge splits
 * while the real pane sits at opacity 0.
 */
export class DropOverlay {
  readonly host: HTMLElement;
  readonly shieldEl: HTMLElement;
  readonly overlayEl: HTMLElement;
  fakeTargetEl: HTMLElement | null = null;

  private hiddenPaneEl: HTMLElement | null = null;
  private hiddenOpacity = "";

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

  setTarget(target: DropTarget | null): void {
    if (!target) {
      this.hideTarget();
      return;
    }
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
    if (this.fakeTargetEl && this.hiddenPaneEl === paneEl) {
      applyRect(this.fakeTargetEl, complement);
      return;
    }
    this.clearFakeTarget();
    const clone = paneEl.cloneNode(true) as HTMLElement;
    clone.classList.add("workspace-fake-target-overlay");
    clone.setAttribute("aria-hidden", "true");
    clone.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"));
    clone.removeAttribute("id");
    clone.querySelectorAll("iframe").forEach((frame) => {
      const placeholder = createDomElement(
        "div",
        "workspace-fake-target-placeholder",
      );
      placeholder.style.width = "100%";
      placeholder.style.height = "100%";
      frame.replaceWith(placeholder);
    });
    const paneRect = rectOf(paneEl);
    const previousOpacity = paneEl.style.opacity;
    this.hiddenOpacity = previousOpacity;
    this.hiddenPaneEl = paneEl;
    paneEl.style.opacity = "0";
    clone.style.opacity = "1";
    clone.style.pointerEvents = "none";
    applyRect(clone, paneRect);
    this.host.append(clone);
    this.fakeTargetEl = clone;
    void clone.offsetHeight;
    applyRect(clone, complement);
  }

  private clearFakeTarget(): void {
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
