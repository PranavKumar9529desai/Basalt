/**
 * DockPanel sizing and collapse contract (ADR-043) — the width follows the
 * store (presets, session restore) and collapsing keeps the panel mounted at
 * width 0, hidden and non-interactive, so the column can slide shut without a
 * remount. This package has no RTL setup file, so cleanup is explicit.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { DockPanel } from "./DockPanel";

const FRAME = 1200;

describe("DockPanel", () => {
  beforeEach(() => {
    Object.defineProperty(document.documentElement, "clientWidth", {
      configurable: true,
      value: FRAME,
    });
  });

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(document.documentElement, "clientWidth");
  });

  it("collapses in place: stays mounted at width 0, hidden, non-interactive", () => {
    const { rerender, container } = render(
      <DockPanel width={240} side="left">
        <span>content</span>
      </DockPanel>,
    );
    const panel = container.firstChild as HTMLElement;
    expect(panel.style.width).toBe("240px");

    rerender(
      <DockPanel width={240} side="left" collapsed>
        <span>content</span>
      </DockPanel>,
    );
    expect(panel.contains(container.querySelector("span"))).toBe(true);
    expect(panel.style.width).toBe("0px");
    expect(panel.style.opacity).toBe("");
    expect(panel.style.visibility).toBe("hidden");
    expect(panel.style.pointerEvents).toBe("none");
    expect(panel.style.transitionProperty).toBe("width, visibility");
  });

  it("follows a width change while mounted (presets, session restore)", () => {
    const { rerender, container } = render(
      <DockPanel width={240} side="left">
        <span>content</span>
      </DockPanel>,
    );
    const panel = container.firstChild as HTMLElement;
    expect(panel.style.width).toBe("240px");

    rerender(
      <DockPanel width={320} side="left">
        <span>content</span>
      </DockPanel>,
    );
    expect(panel.style.width).toBe("320px");
  });

  it("expands back to the stored width and becomes visible", () => {
    const { rerender, container } = render(
      <DockPanel width={240} side="left" collapsed>
        <span>content</span>
      </DockPanel>,
    );
    const panel = container.firstChild as HTMLElement;
    expect(panel.style.width).toBe("0px");
    rerender(
      <DockPanel width={240} side="left">
        <span>content</span>
      </DockPanel>,
    );
    expect(panel.style.width).toBe("240px");
    expect(panel.style.visibility).toBe("visible");
  });

  it("shows the frame-clamped width while keeping a saved wide preference", () => {
    const { container } = render(
      <DockPanel width={1800} side="left">
        <span>content</span>
      </DockPanel>,
    );
    expect((container.firstChild as HTMLElement).style.width).toBe("960px");
  });

  it("keeps the 200px floor for a saved narrow preference", () => {
    const { container } = render(
      <DockPanel width={40} side="left">
        <span>content</span>
      </DockPanel>,
    );
    expect((container.firstChild as HTMLElement).style.width).toBe("200px");
  });

  it("renders the sash slot on the child-facing edge while expanded", () => {
    const { container, rerender } = render(
      <DockPanel width={240} side="right">
        <span>content</span>
      </DockPanel>,
    );
    const sash = container.querySelector<HTMLElement>("[data-dock-sash]");
    expect(sash).not.toBeNull();
    expect(sash?.getAttribute("data-sash-edge")).toBe("start");

    rerender(
      <DockPanel width={240} side="right" collapsed>
        <span>content</span>
      </DockPanel>,
    );
    expect(container.querySelector("[data-dock-sash]")).toBeNull();
  });
});
