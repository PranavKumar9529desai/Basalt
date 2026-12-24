import { describe, expect, it } from "vitest";
import { ViewStateRegistry } from "./viewStateRegistry";

describe("ViewStateRegistry", () => {
  it("registers providers, harvests by id, and disposes cleanly", () => {
    const registry = new ViewStateRegistry();
    const mockProvider = {
      getViewState: () => ({ type: "markdown", scroll: { top: 120 } }),
    };

    const sub = registry.register("tab-1", mockProvider);
    expect(registry.size).toBe(1);
    expect(registry.harvest("tab-1")).toEqual({
      type: "markdown",
      scroll: { top: 120 },
    });

    sub.dispose();
    expect(registry.size).toBe(0);
    expect(registry.harvest("tab-1")).toBeUndefined();
  });

  it("harvestAll collects live states from all registered providers", () => {
    const registry = new ViewStateRegistry();
    registry.register("tab-editor", {
      getViewState: () => ({ type: "markdown", scroll: { top: 100 } }),
    });
    registry.register("tab-canvas", {
      getViewState: () => ({ type: "canvas", zoom: 1.5 }),
    });

    const all = registry.harvestAll();
    expect(all).toEqual({
      "tab-editor": { type: "markdown", scroll: { top: 100 } },
      "tab-canvas": { type: "canvas", zoom: 1.5 },
    });
  });
});
