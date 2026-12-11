/**
 * Agent snapshot seam for ImageLightbox (spec §5.5): the eight toolbar
 * controls are findable by their exact labels, no button carries a
 * native title attribute, and press drives next/zoom/close.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImageLightbox } from "./ImageLightbox";
import type { LightboxImage } from "./types";
import { createAgent } from "../ui/agent";

HTMLElement.prototype.showPopover = function () {};
HTMLElement.prototype.hidePopover = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.checkVisibility = () => true;

const agent = createAgent({ allow: () => true });

const ITEMS: LightboxImage[] = [
  { url: "asset:///vault/photo1.png", target: "photo1.png", alt: "First photo" },
  { url: "asset:///vault/photo2.png", target: "photo2.png", alt: "Second photo" },
];

const LABELS = [
  "Zoom out (-)",
  "Zoom in (+)",
  "Reset zoom (0)",
  "Copy image",
  "Open in default app",
  "Previous image (Left Arrow)",
  "Next image (Right Arrow)",
  "Close (Escape)",
];

function liveButton(label: string) {
  return agent
    .snapshot()
    .find((item) => item.label === label && !item.offPage);
}

afterEach(() => {
  cleanup();
});

describe("ImageLightbox agent snapshot", () => {
  it("exposes the eight exact toolbar labels with no title attributes", () => {
    render(
      <ImageLightbox
        open
        items={ITEMS}
        activeIndex={0}
        onIndexChange={vi.fn()}
        onClose={vi.fn()}
        onCopyImage={vi.fn()}
        onOpenSystem={vi.fn()}
      />,
    );

    for (const label of LABELS) {
      const entry = liveButton(label);
      expect(entry, label).toBeTruthy();
      expect(entry!.actions).toContain("press");
      expect(screen.getByRole("button", { name: label }).hasAttribute("title")).toBe(false);
    }
    for (const button of screen.getAllByRole("button")) {
      expect(button.hasAttribute("title")).toBe(false);
    }
    expect(screen.getByText("1 / 2")).toBeTruthy();
  });

  it("presses Next and Zoom in from the snapshot, then Close", async () => {
    const onIndexChange = vi.fn();
    const onClose = vi.fn();
    render(
      <ImageLightbox
        open
        items={ITEMS}
        activeIndex={0}
        onIndexChange={onIndexChange}
        onClose={onClose}
        onCopyImage={vi.fn()}
        onOpenSystem={vi.fn()}
      />,
    );

    const next = liveButton("Next image (Right Arrow)")!;
    const advanced = await agent.act({
      steps: [{ ref: next.ref, action: "press" }],
    });
    expect(advanced.ok).toBe(true);
    expect(onIndexChange).toHaveBeenCalledWith(1);

    expect(screen.getByText("100%")).toBeTruthy();
    const zoomIn = liveButton("Zoom in (+)")!;
    const zoomed = await agent.act({
      steps: [{ ref: zoomIn.ref, action: "press" }],
    });
    expect(zoomed.ok).toBe(true);
    expect(screen.getByText("130%")).toBeTruthy();

    const close = liveButton("Close (Escape)")!;
    const closed = await agent.act({
      steps: [{ ref: close.ref, action: "press" }],
    });
    expect(closed.ok).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("presses Copy image with the active item from the snapshot", async () => {
    const onCopyImage = vi.fn();
    render(
      <ImageLightbox
        open
        items={ITEMS}
        activeIndex={0}
        onIndexChange={vi.fn()}
        onClose={vi.fn()}
        onCopyImage={onCopyImage}
      />,
    );

    const copy = liveButton("Copy image")!;
    const copied = await agent.act({
      steps: [{ ref: copy.ref, action: "press" }],
    });
    expect(copied.ok).toBe(true);
    expect(onCopyImage).toHaveBeenCalledTimes(1);
    expect(onCopyImage).toHaveBeenCalledWith(ITEMS[0]);
  });
});
