import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearLayout,
  layoutKey,
  loadLayout,
  saveLayout,
  type LayoutSignature,
} from "./layoutCache";

const PATHS = ["a.md", "b.md", "c.md"];
const EDGES = Uint32Array.from([0, 1, 1, 2]);
const KEY = layoutKey(PATHS, EDGES, signature());

function signature(overrides: Partial<LayoutSignature> = {}): LayoutSignature {
  return {
    query: "",
    scope: {
      local: false,
      root: null,
      depth: 1,
      forelinks: true,
      backlinks: true,
      interlinks: true,
    },
    filters: {
      orphans: true,
      tags: false,
      folders: false,
      attachments: false,
      hideUnresolved: true,
    },
    forces: { repulsion: 1000, springLength: 250, springStrength: 1, gravity: 0.26 },
    ...overrides,
  };
}

/** jsdom has no working `localStorage` without a document origin. */
class MemoryStorage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
}

const STORAGE_KEY = "basalt_graph_layout:v2";

beforeEach(() => {
  vi.stubGlobal("localStorage", new MemoryStorage());
});

describe("layoutKey", () => {
  it("is stable for the same inputs", () => {
    expect(layoutKey(PATHS, EDGES.slice(), signature())).toBe(KEY);
    expect(layoutKey([...PATHS], EDGES, signature())).toBe(KEY);
  });

  it("changes when the edge set, node set, or node order changes", () => {
    expect(layoutKey(PATHS, Uint32Array.from([0, 1, 1, 2, 2, 0]), signature())).not.toBe(KEY);
    expect(layoutKey([...PATHS, "d.md"], EDGES, signature())).not.toBe(KEY);
    expect(layoutKey(["a.md", "renamed.md", "c.md"], EDGES, signature())).not.toBe(KEY);
  });

  it("changes with a filter, a scope change, or a force param", () => {
    const base = signature();
    const variants = [
      signature({ filters: { ...base.filters, folders: true } }),
      signature({ filters: { ...base.filters, hideUnresolved: false } }),
      signature({ scope: { ...base.scope, local: true, root: "a.md" } }),
      signature({ forces: { ...base.forces, repulsion: 1200 } }),
      signature({ query: "tag:archive" }),
    ];
    for (const variant of variants) {
      expect(layoutKey(PATHS, EDGES, variant)).not.toBe(KEY);
    }
  });

  it("does not collide across adjacent numeric fields", () => {
    const depthOne = signature({ scope: { ...signature().scope, depth: 1 } });
    const depthEleven = signature({ scope: { ...signature().scope, depth: 11 } });
    expect(layoutKey(PATHS, EDGES, depthOne)).not.toBe(layoutKey(PATHS, EDGES, depthEleven));
  });
});

describe("saveLayout / loadLayout", () => {
  it("round-trips positions addressed by path", () => {
    saveLayout(
      KEY,
      new Map([
        ["a.md", [1.5, -2]],
        ["b.md", [30, 40]],
      ]),
    );

    const stored = loadLayout();
    expect(stored).not.toBeNull();
    expect(stored!.key).toBe(KEY);
    expect(stored!.index.get("a.md")).toBe(0);
    expect(stored!.index.get("b.md")).toBe(1);
    expect([...stored!.positions]).toEqual([1.5, -2, 30, 40]);
  });

  it("keeps node identity across a reordered snapshot", () => {
    saveLayout(
      KEY,
      new Map([
        ["a.md", [1, 2]],
        ["b.md", [3, 4]],
      ]),
    );
    const stored = loadLayout()!;
    // The consumer looks positions up by path, not by index, so a different
    // ordering in the next snapshot still finds its node.
    expect(stored.positions[stored.index.get("b.md")! * 2]).toBe(3);
  });

  it("skips non-finite coordinates instead of poisoning the layout", () => {
    saveLayout(
      KEY,
      new Map([
        ["a.md", [Number.NaN, 2]],
        ["b.md", [3, 4]],
      ]),
    );
    const stored = loadLayout()!;
    expect(stored.index.has("a.md")).toBe(false);
    expect([...stored.positions]).toEqual([3, 4]);
  });

  it("writes nothing when every entry is invalid", () => {
    saveLayout(KEY, new Map([["a.md", [Number.POSITIVE_INFINITY, 0]]]));
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("rejects a corrupt payload", () => {
    saveLayout(KEY, new Map([["a.md", [1, 2]]]));
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...raw, p: "not-base64!!" }));
    expect(loadLayout()).toBeNull();
  });

  it("rejects a payload whose id count disagrees with its coordinates", () => {
    saveLayout(KEY, new Map([["a.md", [1, 2]], ["b.md", [3, 4]]]));
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...raw, ids: "a.md" }));
    expect(loadLayout()).toBeNull();
  });

  it("rejects another format version", () => {
    saveLayout(KEY, new Map([["a.md", [1, 2]]]));
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...raw, v: 1 }));
    expect(loadLayout()).toBeNull();
  });

  it("returns null when nothing was stored", () => {
    expect(loadLayout()).toBeNull();
  });

  it("survives a storage quota failure without leaving a stale entry", () => {
    saveLayout(KEY, new Map([["a.md", [1, 2]]]));
    const storage = localStorage as unknown as MemoryStorage;
    const original = storage.setItem.bind(storage);
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    try {
      saveLayout(KEY, new Map([["b.md", [9, 9]]]));
    } finally {
      storage.setItem = original;
    }
    expect(loadLayout()).toBeNull();
  });

  it("keeps nodes outside the saved subset, so a hidden filter restores", () => {
    saveLayout(KEY, new Map([["a.md", [1, 2]], ["b.md", [3, 4]]]));
    // A filtered rebuild saves only what it showed.
    saveLayout(KEY, new Map([["b.md", [7, 8]]]));

    const stored = loadLayout()!;
    expect(stored.index.has("a.md")).toBe(true);
    expect(stored.positions[stored.index.get("a.md")! * 2]).toBe(1);
    expect(stored.positions[stored.index.get("b.md")! * 2]).toBe(7);
  });

  it("clears both the current and the legacy entry", () => {
    saveLayout(KEY, new Map([["a.md", [1, 2]]]));
    localStorage.setItem("basalt_graph_layout:v1", "legacy");
    clearLayout();
    expect(loadLayout()).toBeNull();
    expect(localStorage.getItem("basalt_graph_layout:v1")).toBeNull();
  });
});
