import { describe, expect, it } from "vitest";
import { isNativeViewDescriptor, type BasaltView } from "./views";

function fakeView(type: string): BasaltView {
  return {
    type,
    mount() {},
    dispose() {},
  };
}

describe("view contracts", () => {
  it("distinguishes native BasaltView descriptors from legacy component descriptors", () => {
    expect(
      isNativeViewDescriptor({
        type: "markdown",
        name: "Markdown",
        createView: () => fakeView("markdown"),
      }),
    ).toBe(true);

    expect(
      isNativeViewDescriptor({
        type: "markdown",
        name: "Markdown",
        component: () => null,
      }),
    ).toBe(false);

    expect(isNativeViewDescriptor(undefined)).toBe(false);
    expect(isNativeViewDescriptor(null)).toBe(false);
  });
});
