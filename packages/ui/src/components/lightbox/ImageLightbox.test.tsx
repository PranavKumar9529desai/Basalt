import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";

// jsdom has no popover layer or Web Animations; the themed tooltip opens into
// one when a trigger is hovered, so the probe below needs the same stubs the
// tooltip suite uses.
HTMLElement.prototype.showPopover = function () {};
HTMLElement.prototype.hidePopover = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.checkVisibility = () => true;
import { ImageLightbox } from "./ImageLightbox";
import type { LightboxImage } from "./types";

const ITEMS: LightboxImage[] = [
  {
    url: "asset:///vault/photo1.png",
    target: "photo1.png",
    alt: "First photo",
  },
  {
    url: "asset:///vault/photo2.png",
    target: "photo2.png",
    alt: "Second photo",
  },
];

describe("ImageLightbox", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders nothing when closed", () => {
    const { container } = render(
      <ImageLightbox
        open={false}
        items={ITEMS}
        activeIndex={0}
        onIndexChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders the active image and counter when open", () => {
    render(
      <ImageLightbox
        open={true}
        items={ITEMS}
        activeIndex={0}
        onIndexChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const img = screen.getByRole("img");
    expect(img).not.toBeNull();
    expect(img.getAttribute("src")).toBe("asset:///vault/photo1.png");
    expect(img.getAttribute("alt")).toBe("First photo");
    expect(screen.getByText("1 / 2")).not.toBeNull();
  });

  it("excludes itself from the window drag region", () => {
    // The window's top band is the frameless title bar's drag surface; a click
    // inside it moves the window and never reaches the DOM, which is how the
    // header buttons (zoom, open, close) went dead at the top of the screen.
    render(
      <ImageLightbox
        open={true}
        items={ITEMS}
        activeIndex={0}
        onIndexChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("dialog").classList.contains("basalt-no-drag-region"),
    ).toBe(true);
  });

  it("shows the themed tooltip and no native title on toolbar buttons", () => {
    vi.useFakeTimers();
    try {
      render(
        <ImageLightbox
          open={true}
          items={ITEMS}
          activeIndex={0}
          onIndexChange={vi.fn()}
          onClose={vi.fn()}
          onCopyImage={vi.fn()}
          onOpenSystem={vi.fn()}
        />,
      );

      const labels = [
        "Zoom out (-)",
        "Zoom in (+)",
        "Reset zoom (0)",
        "Copy image",
        "Open in default app",
        "Previous image (Left Arrow)",
        "Next image (Right Arrow)",
        "Close (Escape)",
      ];
      for (const label of labels) {
        expect(
          screen.getByRole("button", { name: label }).hasAttribute("title"),
        ).toBe(false);
      }

      const zoomIn = screen.getByRole("button", { name: "Zoom in (+)" });

      fireEvent.pointerEnter(zoomIn);
      act(() => {
        vi.advanceTimersByTime(500);
      });

      const tip = screen.getByRole("tooltip");
      expect(tip.textContent).toContain("Zoom in (+)");
      expect(tip.className).toContain("sat-type-compact");
    } finally {
      vi.useRealTimers();
    }
  });

  it("calls onClose when Escape is pressed", () => {
    const onClose = vi.fn();
    render(
      <ImageLightbox
        open={true}
        items={ITEMS}
        activeIndex={0}
        onIndexChange={vi.fn()}
        onClose={onClose}
      />,
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("calls onIndexChange when ArrowRight / ArrowLeft are pressed", () => {
    const onIndexChange = vi.fn();
    render(
      <ImageLightbox
        open={true}
        items={ITEMS}
        activeIndex={0}
        onIndexChange={onIndexChange}
        onClose={vi.fn()}
      />,
    );

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onIndexChange).toHaveBeenCalledWith(1);

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(onIndexChange).toHaveBeenCalledWith(1); // wrapping from 0 to items.length - 1
  });

  it("updates zoom percentage on zoom in/out/reset buttons", () => {
    render(
      <ImageLightbox
        open={true}
        items={ITEMS}
        activeIndex={0}
        onIndexChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText("100%")).not.toBeNull();

    const zoomInBtn = screen.getByRole("button", { name: "Zoom in (+)" });
    expect(zoomInBtn.getAttribute("title")).toBeNull();
    fireEvent.click(zoomInBtn);
    expect(screen.getByText("130%")).not.toBeNull();

    const resetBtn = screen.getByRole("button", { name: "Reset zoom (0)" });
    fireEvent.click(resetBtn);
    expect(screen.getByText("100%")).not.toBeNull();
  });

  it("calls onCopyImage when copy button is clicked", () => {
    const onCopyImage = vi.fn();
    render(
      <ImageLightbox
        open={true}
        items={ITEMS}
        activeIndex={0}
        onIndexChange={vi.fn()}
        onClose={vi.fn()}
        onCopyImage={onCopyImage}
      />,
    );

    const copyBtn = screen.getByRole("button", { name: "Copy image" });
    expect(copyBtn.getAttribute("title")).toBeNull();
    fireEvent.click(copyBtn);
    expect(onCopyImage).toHaveBeenCalledWith(ITEMS[0]);
  });
});
