import { describe, expect, it } from "vitest";
import {
  POPUP_PLACEMENT_DEFAULTS,
  resolveMenuPlacement,
  resolvePopupPlacement,
  resolveSelectPlacement,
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
