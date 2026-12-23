import { describe, expect, it } from "vitest";
import { createGraphLeafStore } from "./graphLeafStore";

describe("createGraphLeafStore", () => {
  it("isolates state across multiple graph leaf instances", () => {
    const globalLeaf = createGraphLeafStore({ query: "tag:global" });
    const localLeaf = createGraphLeafStore({
      local: true,
      localRoot: "notes/Alpha.md",
      localDepth: 2,
    });

    globalLeaf.getState().setQuery("tag:updated");
    localLeaf.getState().setLocalDepth(3);

    expect(globalLeaf.getState().local).toBe(false);
    expect(globalLeaf.getState().query).toBe("tag:updated");
    expect(localLeaf.getState().local).toBe(true);
    expect(localLeaf.getState().localRoot).toBe("notes/Alpha.md");
    expect(localLeaf.getState().localDepth).toBe(3);

    expect(localLeaf.getState().toViewState()).toMatchObject({
      type: "graph",
      local: true,
      localRoot: "notes/Alpha.md",
      localDepth: 3,
    });
  });

  it("migrates legacy clustered and invalid layout modes to auto", () => {
    expect(
      createGraphLeafStore({ layoutMode: "clustered" as never }).getState()
        .layoutMode,
    ).toBe("auto");
    expect(
      createGraphLeafStore({ layoutMode: "bogus" as never }).getState()
        .layoutMode,
    ).toBe("auto");
    expect(
      createGraphLeafStore({ layoutMode: "map" }).getState().layoutMode,
    ).toBe("map");
    expect(
      createGraphLeafStore({ layoutMode: "classic" }).getState().layoutMode,
    ).toBe("classic");
  });

  it("remembers an explicit map lens and resets invalid values to auto", () => {
    const store = createGraphLeafStore({ mapLens: "tags" });
    expect(store.getState().toViewState()).toMatchObject({ mapLens: "tags" });
    store.getState().setMapLens("communities");
    expect(store.getState().mapLens).toBe("communities");
    expect(
      createGraphLeafStore({ mapLens: "bogus" as never }).getState().mapLens,
    ).toBeNull();
  });
});
