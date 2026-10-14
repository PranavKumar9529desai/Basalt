import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useCanvasNodeVisibility } from "./useCanvasNodeVisibility";

class TestIntersectionObserver {
  static instance: TestIntersectionObserver;
  private target: Element | null = null;

  constructor(private readonly callback: IntersectionObserverCallback) {
    TestIntersectionObserver.instance = this;
  }

  observe(target: Element) {
    this.target = target;
  }

  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  trigger(isIntersecting: boolean) {
    if (!this.target) throw new Error("No canvas node was observed");
    this.callback(
      [{ target: this.target, isIntersecting } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
}

function VisibilityProbe({ keepLoaded = false }: { keepLoaded?: boolean }) {
  const { nodeRef, isVisible } = useCanvasNodeVisibility(keepLoaded);
  return <div ref={nodeRef} data-visible={String(isVisible)} />;
}

afterEach(() => vi.unstubAllGlobals());

describe("useCanvasNodeVisibility", () => {
  it("unloads offscreen content, restores it on entry, and keeps pinned nodes loaded", () => {
    vi.stubGlobal("IntersectionObserver", TestIntersectionObserver);
    const { container, rerender, unmount } = render(<VisibilityProbe />);
    const node = container.firstElementChild!;
    const observer = TestIntersectionObserver.instance;

    expect(node.getAttribute("data-visible")).toBe("false");
    act(() => observer.trigger(true));
    expect(node.getAttribute("data-visible")).toBe("true");

    rerender(<VisibilityProbe keepLoaded />);
    act(() => observer.trigger(false));
    expect(node.getAttribute("data-visible")).toBe("true");

    rerender(<VisibilityProbe />);
    expect(node.getAttribute("data-visible")).toBe("false");
    unmount();
  });
});
