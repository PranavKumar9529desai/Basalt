import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearLayout,
  layoutKey,
  loadLayout,
  saveLayout,
  topologyKey,
  type LayoutSignature,
} from "./layoutCache";

const PATHS = ["a.md", "b.md", "c.md"];
const EDGES = Uint32Array.from([0, 1, 1, 2]);
const VAULT = "/vaults/one";
const VIEW = layoutKey(PATHS, EDGES, signature());
const FORCES = signature().forces;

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

const STORAGE_KEY = "basalt_graph_layout:v6";

function save(
  entries: Map<string, [number, number]>,
  overrides: {
    key?: string;
    topology?: string;
    vault?: string;
    allowedPaths?: ReadonlySet<string>;
  } = {},
): void {
  saveLayout({
    key: overrides.key ?? VIEW,
    topology: overrides.topology ?? topologyKey(PATHS, EDGES),
    vault: overrides.vault ?? VAULT,
    entries,
    allowedPaths: overrides.allowedPaths,
  });
}

beforeEach(() => {
  vi.stubGlobal("localStorage", new MemoryStorage());
});

describe("layoutKey", () => {
  it("is stable for the same inputs", () => {
    expect(layoutKey(PATHS, EDGES, signature())).toBe(VIEW);
    expect(layoutKey([...PATHS], EDGES.slice(), signature())).toBe(VIEW);
  });

  it("pins the force-model identity in both cache keys", () => {
    // A force-law change fails this test, so the cache is invalidated
    // deliberately rather than silently reused.
    expect(VIEW).toBe("67b706c0");
    expect(topologyKey(PATHS, EDGES)).toBe("acec250c");
  });

  it("ignores node and edge ordering of the same path graph", () => {
    // The Rust snapshot appends tag/unresolved nodes in hash-map order and can
    // emit a reciprocal pair in either direction; neither changes the layout.
    // [c, a, b] renumbers the same graph: a=1, b=2, c=0, so the edges become
    // a–b (1,2) and b–c (2,0).
    expect(layoutKey(["c.md", "a.md", "b.md"], Uint32Array.from([1, 2, 2, 0]), signature())).toBe(
      VIEW,
    );
    // Same edges, reversed pair order and endpoint order.
    expect(layoutKey(PATHS, Uint32Array.from([2, 1, 1, 0]), signature())).toBe(VIEW);
  });

  it("distinguishes the same indices wired to different paths", () => {
    // Indices alone are not identity: (0,1),(1,2) over [c,a,b] is a different
    // link graph (c–a, a–b), even though the index pairs match.
    expect(layoutKey(["c.md", "a.md", "b.md"], EDGES, signature())).not.toBe(VIEW);
  });

  it("keeps two nodes that share a path distinct", () => {
    // A folder and a tag can both be named "dsa"; edges must not collapse.
    const dup = ["dsa", "dsa", "x.md"];
    const toFirst = layoutKey(dup, Uint32Array.from([0, 2]), signature());
    const toSecond = layoutKey(dup, Uint32Array.from([1, 2]), signature());
    expect(toFirst).not.toBe(toSecond);
  });

  it("changes when the edge set, node set, or node identity changes", () => {
    expect(layoutKey(PATHS, Uint32Array.from([0, 1, 1, 2, 2, 0]), signature())).not.toBe(VIEW);
    expect(layoutKey([...PATHS, "d.md"], EDGES, signature())).not.toBe(VIEW);
    expect(layoutKey(["a.md", "renamed.md", "c.md"], EDGES, signature())).not.toBe(VIEW);
  });

  it("changes with a filter, a local scope change, or a force param", () => {
    const base = signature();
    const variants = [
      signature({ filters: { ...base.filters, folders: true } }),
      signature({ filters: { ...base.filters, hideUnresolved: false } }),
      signature({ scope: { ...base.scope, local: true, root: "a.md" } }),
      signature({ forces: { ...base.forces, repulsion: 1200 } }),
      signature({ query: "tag:archive" }),
    ];
    for (const variant of variants) {
      expect(layoutKey(PATHS, EDGES, variant)).not.toBe(VIEW);
    }
  });

  it("ignores the active note outside local mode", () => {
    const base = signature();
    const withActiveNote = signature({
      scope: { ...base.scope, local: false, root: "active-note.md" },
    });
    expect(layoutKey(PATHS, EDGES, withActiveNote)).toBe(VIEW);
    const local = signature({
      scope: { ...base.scope, local: true, root: "active-note.md" },
    });
    const otherLocal = signature({
      scope: { ...base.scope, local: true, root: "other.md" },
    });
    expect(layoutKey(PATHS, EDGES, local)).not.toBe(layoutKey(PATHS, EDGES, otherLocal));
  });

  it("does not collide across adjacent numeric fields", () => {
    const depthOne = signature({ scope: { ...signature().scope, depth: 1 } });
    const depthEleven = signature({ scope: { ...signature().scope, depth: 11 } });
    expect(layoutKey(PATHS, EDGES, depthOne)).not.toBe(layoutKey(PATHS, EDGES, depthEleven));
  });
});

describe("topologyKey", () => {
  it("is order-independent and ignores force params", () => {
    const base = topologyKey(PATHS, EDGES);
    expect(topologyKey(["c.md", "b.md", "a.md"], EDGES.slice())).toBe(base);
    // Forces belong to the view key; the same graph is a valid warm start.
    const heavier = signature({ forces: { ...FORCES, springLength: 300 } });
    expect(layoutKey(PATHS, EDGES, heavier)).not.toBe(VIEW);
  });

  it("is namespaced apart from the view key", () => {
    expect(topologyKey(PATHS, EDGES)).not.toBe(VIEW);
  });
});

describe("saveLayout / loadLayout", () => {
  it("round-trips positions addressed by path", () => {
    save(
      new Map([
        ["a.md", [1.5, -2]],
        ["b.md", [30, 40]],
      ]),
    );

    const stored = loadLayout(VAULT)!;
    expect(stored).not.toBeNull();
    expect(stored.key).toBe(VIEW);
    expect(stored.topology).toBe(topologyKey(PATHS, EDGES));
    expect(stored.index.get("a.md")).toBe(0);
    expect(stored.index.get("b.md")).toBe(1);
    expect([...stored.positions]).toEqual([1.5, -2, 30, 40]);
  });

  it("keeps node identity across a reordered snapshot", () => {
    save(
      new Map([
        ["a.md", [1, 2]],
        ["b.md", [3, 4]],
      ]),
    );
    const stored = loadLayout(VAULT)!;
    expect(stored.positions[stored.index.get("b.md")! * 2]).toBe(3);
  });

  it("returns null for another vault", () => {
    save(new Map([["a.md", [1, 2]]]));
    expect(loadLayout("/vaults/two")).toBeNull();
  });

  it("prunes positions that no longer exist in the vault", () => {
    save(
      new Map([
        ["a.md", [1, 2]],
        ["gone.md", [9, 9]],
        ["b.md", [3, 4]],
      ]),
    );
    const stored = loadLayout(VAULT, new Set(["a.md", "b.md"]))!;
    expect([...stored.index.keys()]).toEqual(["a.md", "b.md"]);
    expect([...stored.positions]).toEqual([1, 2, 3, 4]);
    expect(loadLayout(VAULT, new Set(["other.md"]))).toBeNull();
  });

  it("skips non-finite coordinates instead of poisoning the layout", () => {
    save(
      new Map([
        ["a.md", [Number.NaN, 2]],
        ["b.md", [3, 4]],
      ]),
    );
    const stored = loadLayout(VAULT)!;
    expect(stored.index.has("a.md")).toBe(false);
    expect([...stored.positions]).toEqual([3, 4]);
  });

  it("drops entries outside the allowed path set on save", () => {
    save(
      new Map([
        ["a.md", [1, 2]],
        ["foreign.md", [9, 9]],
      ]),
      { allowedPaths: new Set(["a.md"]) },
    );
    const stored = loadLayout(VAULT)!;
    expect(stored.index.has("foreign.md")).toBe(false);
  });

  it("writes nothing when every entry is invalid", () => {
    save(new Map([["a.md", [Number.POSITIVE_INFINITY, 0]]]));
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("rejects a corrupt payload", () => {
    save(new Map([["a.md", [1, 2]]]));
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...raw, p: "not-base64!!" }));
    expect(loadLayout(VAULT)).toBeNull();
  });

  it("rejects a payload whose id count disagrees with its coordinates", () => {
    save(
      new Map([
        ["a.md", [1, 2]],
        ["b.md", [3, 4]],
      ]),
    );
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...raw, ids: "a.md" }));
    expect(loadLayout(VAULT)).toBeNull();
  });

  it("rejects another format version", () => {
    save(new Map([["a.md", [1, 2]]]));
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...raw, v: 2 }));
    expect(loadLayout(VAULT)).toBeNull();
  });

  it("returns null when nothing was stored", () => {
    expect(loadLayout(VAULT)).toBeNull();
  });

  it("survives a storage quota failure without leaving a stale entry", () => {
    save(new Map([["a.md", [1, 2]]]));
    const storage = localStorage as unknown as MemoryStorage;
    const original = storage.setItem.bind(storage);
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    try {
      save(new Map([["b.md", [9, 9]]]));
    } finally {
      storage.setItem = original;
    }
    expect(loadLayout(VAULT)).toBeNull();
  });

  it("drops positions from another topology instead of merging them", () => {
    save(
      new Map([
        ["a.md", [1, 2]],
        ["b.md", [3, 4]],
      ]),
      { topology: topologyKey(PATHS, EDGES) },
    );
    save(new Map([["b.md", [7, 8]]]), {
      topology: topologyKey([...PATHS, "d.md"], EDGES),
    });

    const stored = loadLayout(VAULT)!;
    expect([...stored.index.keys()]).toEqual(["b.md"]);
    expect(stored.topology).toBe(topologyKey([...PATHS, "d.md"], EDGES));
  });

  it("keeps nodes outside the saved subset, so a hidden filter restores", () => {
    save(
      new Map([
        ["a.md", [1, 2]],
        ["b.md", [3, 4]],
      ]),
    );
    // A filtered rebuild saves only what it showed.
    save(new Map([["b.md", [7, 8]]]));

    const stored = loadLayout(VAULT)!;
    expect(stored.index.has("a.md")).toBe(true);
    expect(stored.positions[stored.index.get("a.md")! * 2]).toBe(1);
    expect(stored.positions[stored.index.get("b.md")! * 2]).toBe(7);
  });

  it("clears the current and every legacy entry", () => {
    save(new Map([["a.md", [1, 2]]]));
    localStorage.setItem("basalt_graph_layout:v3", "legacy");
    localStorage.setItem("basalt_graph_layout:v2", "legacy");
    localStorage.setItem("basalt_graph_layout:v1", "legacy");
    clearLayout();
    expect(loadLayout(VAULT)).toBeNull();
    expect(localStorage.getItem("basalt_graph_layout:v3")).toBeNull();
    expect(localStorage.getItem("basalt_graph_layout:v2")).toBeNull();
    expect(localStorage.getItem("basalt_graph_layout:v1")).toBeNull();
  });
});
