import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it } from "vitest";
import { ScrollArea } from "./scroll-area";

Element.prototype.getAnimations = () => [];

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
});
