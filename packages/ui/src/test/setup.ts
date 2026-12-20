import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// jsdom has no ResizeObserver, which @tanstack/react-virtual depends on.
// Fire the callback once on observe so the virtualizer measures the scroll
// element and renders its rows. A suite that installs a richer stub in its
// own setup replaces this default.
class ResizeObserverStub {
  private cb: ResizeObserverCallback;
  private firing = false;
  constructor(cb: ResizeObserverCallback) {
    this.cb = cb;
  }
  observe(el: Element) {
    // Guard the synchronous stub's re-entrant callback so
    // @tanstack/virtual-core can cache the observed row before measuring it.
    if (this.firing) return;
    this.firing = true;
    try {
      this.cb(
        [
          {
            target: el,
            contentRect: el.getBoundingClientRect(),
            borderBoxSize: [],
            contentBoxSize: [],
            devicePixelContentBoxSize: [],
          } as unknown as ResizeObserverEntry,
        ],
        this as unknown as ResizeObserver,
      );
    } finally {
      this.firing = false;
    }
  }
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver =
  globalThis.ResizeObserver ??
  (ResizeObserverStub as unknown as typeof ResizeObserver);

// jsdom lacks the top-layer popover APIs ui-sdk popups call: unguarded
// getAnimations reads throw, and closed-popover UA styles hide open panels
// from role queries. Guards keep real implementations intact; stubs mark
// panels open via the `open` attribute and a style rule displays [data-open]
// popovers. Top-layer stacking and :popover-open matching stay unimplemented
// under jsdom.
if (typeof HTMLElement.prototype.showPopover !== "function") {
  HTMLElement.prototype.showPopover = function () {
    this.setAttribute("open", "");
  };
}
if (typeof HTMLElement.prototype.hidePopover !== "function") {
  HTMLElement.prototype.hidePopover = function () {
    this.removeAttribute("open");
  };
}
if (typeof HTMLElement.prototype.togglePopover !== "function") {
  HTMLElement.prototype.togglePopover = function (force?: boolean) {
    const open = force ?? !this.hasAttribute("open");
    if (open) {
      this.setAttribute("open", "");
    } else {
      this.removeAttribute("open");
    }
    return open;
  };
}
if (typeof Element.prototype.getAnimations !== "function") {
  Element.prototype.getAnimations = () => [];
}
if (typeof Element.prototype.scrollIntoView !== "function") {
  Element.prototype.scrollIntoView = () => undefined;
}
if (typeof Element.prototype.checkVisibility !== "function") {
  Element.prototype.checkVisibility = function () {
    if (!this.isConnected) {
      return false;
    }
    for (
      let node: HTMLElement | null = this as HTMLElement;
      node;
      node = node.parentElement
    ) {
      if (node.hidden) {
        return false;
      }
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") {
        return false;
      }
    }
    return true;
  };
}
if (!document.querySelector("style[data-basalt-popover-stub]")) {
  const style = document.createElement("style");
  style.setAttribute("data-basalt-popover-stub", "");
  style.textContent = "[popover][data-open] { display: block !important }";
  document.head.append(style);
}

// Unmount each render between tests. Suites that also call cleanup() keep
// working: a second cleanup on an empty tree finds nothing mounted.
//
// The @testing-library/react import above and the absence of jest-dom
// matchers here ride the same existing pattern: neither package is declared
// in this package's package.json (apps/desktop declares both), so both
// resolve through the workspace-hoisted install — the same way existing
// suites in this package already import @testing-library/react per-file.
afterEach(() => {
  cleanup();
});
