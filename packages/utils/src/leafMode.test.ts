import { describe, expect, it } from "vitest";
import { leafModeForEvent, leafModeOrDefault } from "./leafMode";

function mouseEvent(init: Partial<MouseEvent> = {}): MouseEvent {
  return {
    button: 0,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...init,
  } as MouseEvent;
}

describe("leafModeForEvent", () => {
  it("returns null for a plain click", () => {
    expect(leafModeForEvent(mouseEvent())).toBeNull();
  });

  it("maps Mod to a new tab and Mod+Alt to a split", () => {
    expect(leafModeForEvent(mouseEvent({ ctrlKey: true }))).toBe("tab");
    expect(leafModeForEvent(mouseEvent({ ctrlKey: true, altKey: true }))).toBe(
      "split",
    );
  });

  it("maps middle-click to a new tab", () => {
    expect(leafModeForEvent(mouseEvent({ button: 1 }))).toBe("tab");
  });

  it("defaults to current", () => {
    expect(leafModeOrDefault(mouseEvent())).toBe("current");
  });
});
