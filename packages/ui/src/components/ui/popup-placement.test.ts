import { describe, expect, it } from "vitest";
import {
  POPUP_ANIMATION_CLASS,
  POPUP_PLACEMENT_DEFAULTS,
  POPUP_SCROLL_CLASS,
  menuContentClassName,
  popoverContentClassName,
  resolveMenuPlacement,
  resolvePopupPlacement,
  resolveSelectPlacement,
  selectContentClassName,
  tooltipContentClassName,
} from "./popup-placement";

describe("POPUP_PLACEMENT_DEFAULTS", () => {
  it("pins the shared popup defaults", () => {
    expect(POPUP_PLACEMENT_DEFAULTS).toEqual({
      side: "bottom",
      align: "center",
      sideOffset: 4,
      alignOffset: 0,
      collisionPadding: 12,
    });
  });
});

describe("resolvePopupPlacement", () => {
  it("falls back to the shared defaults", () => {
    expect(resolvePopupPlacement({})).toEqual({
      side: "bottom",
      align: "center",
      sideOffset: 4,
      alignOffset: 0,
      collisionPadding: 12,
    });
  });

  it("keeps explicit overrides", () => {
    expect(
      resolvePopupPlacement({
        side: "top",
        align: "end",
        sideOffset: 8,
        alignOffset: 3,
        collisionPadding: 20,
      }),
    ).toEqual({
      side: "top",
      align: "end",
      sideOffset: 8,
      alignOffset: 3,
      collisionPadding: 20,
    });
  });
});

describe("resolveMenuPlacement", () => {
  it("pins dropdown defaults", () => {
    expect(resolveMenuPlacement("dropdown", {})).toEqual({
      side: "bottom",
      align: "start",
      sideOffset: 2,
      alignOffset: 0,
      collisionPadding: 12,
    });
  });

  it("pins context-menu defaults", () => {
    expect(resolveMenuPlacement("context", {})).toEqual({
      side: "right",
      align: "start",
      sideOffset: 0,
      alignOffset: 4,
      collisionPadding: 12,
    });
  });

  it("keeps explicit overrides on both surfaces", () => {
    expect(
      resolveMenuPlacement("dropdown", { side: "left", sideOffset: 9 }),
    ).toEqual({
      side: "left",
      align: "start",
      sideOffset: 9,
      alignOffset: 0,
      collisionPadding: 12,
    });
    expect(
      resolveMenuPlacement("context", { side: "bottom", alignOffset: 1 }),
    ).toEqual({
      side: "bottom",
      align: "start",
      sideOffset: 0,
      alignOffset: 1,
      collisionPadding: 12,
    });
  });
});

describe("resolveSelectPlacement", () => {
  it("pins the select align default", () => {
    expect(resolveSelectPlacement({})).toEqual({
      side: "bottom",
      align: "start",
      sideOffset: 4,
      alignOffset: 0,
      collisionPadding: 12,
    });
  });

  it("keeps an explicit align override", () => {
    expect(resolveSelectPlacement({ align: "end" })).toEqual({
      side: "bottom",
      align: "end",
      sideOffset: 4,
      alignOffset: 0,
      collisionPadding: 12,
    });
  });
});

describe("popup content class builders", () => {
  it("bakes sat tokens into the popover builder", () => {
    const classes = popoverContentClassName("extra-pop");
    expect(classes).toContain("bg-[var(--sat-editor-popover-bg)]");
    expect(classes).toContain("text-[var(--sat-text-primary)]");
    expect(classes).toContain("border-[var(--sat-layout-border)]");
    expect(classes).toContain("shadow-[var(--sat-shadow-lg)]");
    expect(classes).not.toContain("bg-popover");
    expect(classes).not.toContain("text-popover-foreground");
    expect(classes).not.toContain("ring-foreground");
    expect(classes).toContain(POPUP_ANIMATION_CLASS);
    expect(classes).toContain(POPUP_SCROLL_CLASS);
    expect(classes).toContain("extra-pop");
  });

  it("builds the menu content class with the lg shadow token", () => {
    const classes = menuContentClassName();
    expect(classes).toContain("min-w-40");
    expect(classes).toContain("max-w-[min(20rem,calc(100vw-1.5rem))]");
    expect(classes).toContain("bg-[var(--sat-editor-popover-bg)]");
    expect(classes).toContain("shadow-[var(--sat-shadow-lg)]");
    expect(classes).not.toContain("shadow-2xl");
    expect(classes).toContain(POPUP_ANIMATION_CLASS);
    expect(classes).toContain(POPUP_SCROLL_CLASS);
    expect(menuContentClassName("mine")).toContain("mine");
  });

  it("builds the select content class with animation and the lg shadow token", () => {
    const classes = selectContentClassName();
    expect(classes).toContain("min-w-[160px]");
    expect(classes).toContain("max-w-[min(20rem,calc(100vw-1.5rem))]");
    expect(classes).toContain("shadow-[var(--sat-shadow-lg)]");
    expect(classes).not.toContain("shadow-2xl");
    expect(classes).toContain(POPUP_ANIMATION_CLASS);
    expect(classes).toContain(POPUP_SCROLL_CLASS);
  });

  it("builds the tooltip content class without scroll classes", () => {
    const classes = tooltipContentClassName("mine");
    expect(classes).toContain("max-w-[300px]");
    expect(classes).toContain("bg-[var(--sat-editor-popover-bg)]");
    expect(classes).toContain(POPUP_ANIMATION_CLASS);
    expect(classes).not.toContain("overflow-y-auto");
    expect(classes).not.toContain("--available-height");
    expect(classes).toContain("mine");
  });

  it("keeps animation and scroll constants non-empty", () => {
    expect(POPUP_ANIMATION_CLASS).toContain("data-open:animate-in");
    expect(POPUP_SCROLL_CLASS).toContain("overflow-y-auto");
  });
});
