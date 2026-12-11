import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it } from "vitest";
import { ScrollArea, createScrollAreaController } from "./scroll-area";

Element.prototype.getAnimations = () => [];
// jsdom has no Element.scrollTo, which the vendor controller calls.
Element.prototype.scrollTo = () => undefined;

describe("ScrollArea", () => {
  it("renders children inside the viewport scroller", () => {
    const { container } = render(
      <ScrollArea className="h-full">
        <p>Scrollable content</p>
      </ScrollArea>,
    );
    expect(screen.getByText("Scrollable content")).toBeTruthy();
    const root = container.querySelector('[data-slot="scroll-area"]');
    const viewport = container.querySelector(
      '[data-slot="scroll-area-viewport"]',
    );
    expect(root).toBeTruthy();
    expect(viewport?.textContent).toContain("Scrollable content");
  });

  it("renders a custom vertical scrollbar with a thumb", () => {
    const { container } = render(
      <ScrollArea>
        <p>Content</p>
      </ScrollArea>,
    );
    const scrollbar = container.querySelector(
      '[data-slot="scroll-area-scrollbar"]',
    );
    expect(scrollbar).toBeTruthy();
    expect(scrollbar?.getAttribute("data-orientation")).toBe("vertical");
    expect(
      container.querySelector('[data-slot="scroll-area-thumb"]'),
    ).toBeTruthy();
    expect(
      container.querySelector('[data-slot="scroll-area-corner"]'),
    ).toBeTruthy();
  });

  it("forwards viewportRef to the scrollable viewport element", () => {
    const viewportRef = createRef<HTMLDivElement>();
    const { container } = render(
      <ScrollArea viewportRef={viewportRef}>
        <p>Content</p>
      </ScrollArea>,
    );
    expect(viewportRef.current).not.toBeNull();
    expect(viewportRef.current?.getAttribute("data-slot")).toBe(
      "scroll-area-viewport",
    );
    expect(viewportRef.current?.textContent).toContain("Content");
    expect(
      container.querySelector('[data-slot="scroll-area-viewport"]'),
    ).toBe(viewportRef.current);
  });
  it("accepts a visibility type and still renders the scrollbar", () => {
    // jsdom has no layout, so the vendor never overflows and type-driven
    // scrollbar visibility is unobservable here; assert the passthrough
    // renders the full chrome instead (geometry is covered in Chromium).
    const { container } = render(
      <ScrollArea type="always">
        <p>Typed content</p>
      </ScrollArea>,
    );
    expect(
      container.querySelector('[data-slot="scroll-area"]'),
    ).toBeTruthy();
    expect(
      container.querySelector('[data-slot="scroll-area-scrollbar"]'),
    ).toBeTruthy();
    expect(
      container.querySelector('[data-slot="scroll-area-thumb"]'),
    ).toBeTruthy();
  });

  it("bakes the thumb token instead of the bridge bg-border", () => {
    const { container } = render(
      <ScrollArea>
        <p>Content</p>
      </ScrollArea>,
    );
    const thumb = container.querySelector('[data-slot="scroll-area-thumb"]');
    expect(thumb?.className).toContain("bg-[var(--sat-layout-border)]");
    expect((thumb?.className ?? "").split(" ")).not.toContain("bg-border");
  });

  it("accepts a vendor controller without breaking rendering", () => {
    const controller = createScrollAreaController();
    const { container } = render(
      <ScrollArea controller={controller}>
        <p>Controlled content</p>
      </ScrollArea>,
    );
    expect(
      container.querySelector('[data-slot="scroll-area-viewport"]')
        ?.textContent,
    ).toContain("Controlled content");
    expect(controller.isAtStart()).toBe(true);
    controller.scrollToStart();
    controller.scrollToEnd();
  });
});
