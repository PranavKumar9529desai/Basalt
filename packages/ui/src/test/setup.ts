import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// jsdom has no ResizeObserver, which @tanstack/react-virtual depends on.
// Fire the callback once on observe so the virtualizer measures the scroll
// element and renders its rows. A suite that installs a richer stub in its
// own setup replaces this default.
class ResizeObserverStub {
  private cb: ResizeObserverCallback;
  constructor(cb: ResizeObserverCallback) {
    this.cb = cb;
  }
  observe(el: Element) {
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
  }
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver =
  globalThis.ResizeObserver ??
  (ResizeObserverStub as unknown as typeof ResizeObserver);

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
