// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PreviewFrame } from "./PreviewFrame";

afterEach(cleanup);

describe("PreviewFrame", () => {
  it("caps contain inner box to 1x intrinsicSize in full variant and uncapped in compact", () => {
    const { container: fullContainer } = render(
      <PreviewFrame
        fit="contain"
        variant="full"
        intrinsicSize={{ width: 240, height: 120 }}
      >
        <svg viewBox="0 0 240 120" />
      </PreviewFrame>,
    );
    const fullInner = fullContainer.querySelector<HTMLElement>(
      "[data-preview-frame-inner]",
    );
    expect(fullInner?.style.maxWidth).toBe("240px");
    expect(fullInner?.style.maxHeight).toBe("120px");

    const { container: compactContainer } = render(
      <PreviewFrame
        fit="contain"
        variant="compact"
        intrinsicSize={{ width: 240, height: 120 }}
      >
        <svg viewBox="0 0 240 120" />
      </PreviewFrame>,
    );
    const compactInner = compactContainer.querySelector<HTMLElement>(
      "[data-preview-frame-inner]",
    );
    expect(compactInner?.style.maxWidth).toBe("");
    expect(compactInner?.style.maxHeight).toBe("");
  });

  it("applies top alignment in contain and cover modes", () => {
    const { container: containContainer } = render(
      <PreviewFrame fit="contain" align="top">
        <svg viewBox="0 0 100 100" />
      </PreviewFrame>,
    );
    const frame = containContainer.querySelector<HTMLElement>(
      '[data-preview-frame="contain"]',
    );
    expect(frame?.getAttribute("data-preview-align")).toBe("top");
    expect(frame?.className).toContain("items-start");

    const { container: coverContainer } = render(
      <PreviewFrame fit="cover" align="top">
        <img src="asset://localhost/pic.png" alt="" />
      </PreviewFrame>,
    );
    const coverFrame = coverContainer.querySelector<HTMLElement>(
      '[data-preview-frame="cover"]',
    );
    expect(coverFrame?.className).toContain("[&>img]:object-top");
  });

  it("scales page content from widthHint and updates on ResizeObserver", () => {
    let observerCallback: ResizeObserverCallback | null = null;
    const OriginalResizeObserver = globalThis.ResizeObserver;
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        observerCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    try {
      const { container } = render(
        <PreviewFrame fit="page" virtualWidth={640} widthHint={200}>
          <div>Doc</div>
        </PreviewFrame>,
      );

      const scaled = container.querySelector<HTMLElement>("[data-scaled-preview]");
      expect(scaled?.style.width).toBe("640px");
      // (200 - 2) / 640 = 0.309375
      expect(scaled?.style.transform).toBe(`scale(${198 / 640})`);

      act(() => {
        observerCallback?.(
          [
            {
              contentRect: { width: 322, height: 400 },
            } as ResizeObserverEntry,
          ],
          {} as ResizeObserver,
        );
      });

      // (322 - 2) / 640 = 0.5
      expect(scaled?.style.transform).toBe("scale(0.5)");
    } finally {
      globalThis.ResizeObserver = OriginalResizeObserver;
    }
  });

  it("passes measured size to render-prop children", () => {
    let observerCallback: ResizeObserverCallback | null = null;
    const OriginalResizeObserver = globalThis.ResizeObserver;
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        observerCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    try {
      const { container } = render(
        <PreviewFrame fit="contain">
          {(size) => (
            <div data-measured={size ? `${size.width}x${size.height}` : "none"} />
          )}
        </PreviewFrame>,
      );

      expect(
        container.querySelector("[data-measured]")?.getAttribute("data-measured"),
      ).toBe("none");

      act(() => {
        observerCallback?.(
          [
            {
              contentRect: { width: 256.4, height: 319.8 },
            } as ResizeObserverEntry,
          ],
          {} as ResizeObserver,
        );
      });

      expect(
        container.querySelector("[data-measured]")?.getAttribute("data-measured"),
      ).toBe("256x320");
    } finally {
      globalThis.ResizeObserver = OriginalResizeObserver;
    }
  });
});
