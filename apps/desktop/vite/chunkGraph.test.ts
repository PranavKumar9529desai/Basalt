// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  checkChunkGraph,
  normalizeChunkName,
  parseEmittedGraph,
  stronglyConnectedComponents,
  type ChunkGraphPolicy,
  type EmittedGraph,
} from "./chunkGraph";

function graphOf(
  edges: Record<string, string[]>,
  options: {
    entry?: string;
    sizes?: Record<string, number>;
  } = {},
): EmittedGraph {
  const files = Object.keys(edges).sort();
  return {
    files,
    edges: new Map(Object.entries(edges)),
    entry: options.entry ?? files[0] ?? "",
    sizes: new Map(files.map((file) => [file, options.sizes?.[file] ?? 1])),
  };
}

const cleanPolicy: ChunkGraphPolicy = {
  entryForbiddenPrefixes: [],
  forbiddenPairs: [],
  bandCeilings: [],
  sccBaseline: [],
};

describe("normalizeChunkName", () => {
  it.each([
    ["app-shared-AbC12345.js", "app-shared"],
    ["index-B2QbEuoJ.js", "index"],
    ["AssetsView-hGd4fc-1.js", "AssetsView"],
    // Exactly one trailing hash is stripped; the upstream prebundled
    // segment stays part of the name.
    [
      "architectureDiagram-5GKGNRK7-CZMU8MR9.js",
      "architectureDiagram-5GKGNRK7",
    ],
    ["plain.js", "plain"],
    ["short-AbC1234.js", "short-AbC1234"],
    ["long-AbC123456.js", "long-AbC123456"],
    ["assets/ui-core-XyZ98765.js", "ui-core"],
  ])("maps %s to %s", (file, expected) => {
    expect(normalizeChunkName(file)).toBe(expected);
  });

  it("is stable across rebuild hashes", () => {
    expect(normalizeChunkName("editor-controller-AAAA1111.js")).toBe(
      normalizeChunkName("editor-controller-ZzZ99999.js"),
    );
  });
});

describe("stronglyConnectedComponents", () => {
  it("finds a two-chunk cycle and leaves the tail singleton", () => {
    const graph = graphOf({
      "a-11111111.js": ["b-22222222.js"],
      "b-22222222.js": ["a-11111111.js"],
      "c-33333333.js": ["a-11111111.js"],
    });
    expect(stronglyConnectedComponents(graph)).toEqual([
      ["a-11111111.js", "b-22222222.js"],
      ["c-33333333.js"],
    ]);
  });

  it("keeps diamond graphs acyclic", () => {
    const graph = graphOf({
      "a-11111111.js": ["b-22222222.js", "c-33333333.js"],
      "b-22222222.js": ["d-44444444.js"],
      "c-33333333.js": ["d-44444444.js"],
      "d-44444444.js": [],
    });
    const components = stronglyConnectedComponents(graph);
    expect(components.every((component) => component.length === 1)).toBe(true);
  });

  it("separates cycles joined by a one-way cross edge", () => {
    const graph = graphOf({
      "a-11111111.js": ["b-22222222.js"],
      "b-22222222.js": ["a-11111111.js", "c-33333333.js"],
      "c-33333333.js": ["d-44444444.js"],
      "d-44444444.js": ["c-33333333.js"],
    });
    expect(stronglyConnectedComponents(graph)).toEqual([
      ["a-11111111.js", "b-22222222.js"],
      ["c-33333333.js", "d-44444444.js"],
    ]);
  });

  it("ignores edges to missing files", () => {
    const graph = graphOf({
      "a-11111111.js": ["ghost-99999999.js"],
    });
    expect(stronglyConnectedComponents(graph)).toEqual([["a-11111111.js"]]);
  });
});

describe("checkChunkGraph closures", () => {
  it("reports the entry-reachable chain to a forbidden lazy band", () => {
    const graph = graphOf(
      {
        "index-11111111.js": ["mid-22222222.js"],
        "mid-22222222.js": ["ui-popup-33333333.js"],
        "ui-popup-33333333.js": [],
      },
      { entry: "index-11111111.js" },
    );
    const diagnostics = checkChunkGraph(graph, {
      ...cleanPolicy,
      entryForbiddenPrefixes: ["ui-popup-"],
    });
    const forbidden = diagnostics.filter(
      (diagnostic) => diagnostic.kind === "entry-forbidden",
    );
    expect(forbidden).toHaveLength(1);
    expect(forbidden[0]?.message).toBe(
      "static chain to ui-popup-: index-11111111.js <- mid-22222222.js <- ui-popup-33333333.js",
    );
  });

  it("does not flag dynamic-only references (not static edges)", () => {
    const graph = graphOf(
      {
        "index-11111111.js": [],
        "ui-popup-33333333.js": [],
      },
      { entry: "index-11111111.js" },
    );
    const diagnostics = checkChunkGraph(graph, {
      ...cleanPolicy,
      entryForbiddenPrefixes: ["ui-popup-"],
    });
    expect(
      diagnostics.filter((diagnostic) => diagnostic.severity === "error"),
    ).toEqual([]);
  });

  it("reports the source chain for a forbidden chunk pair", () => {
    const graph = graphOf({
      "app-shared-11111111.js": ["mid-22222222.js"],
      "editor-controller-33333333.js": [],
      "mid-22222222.js": ["editor-controller-33333333.js"],
    });
    const diagnostics = checkChunkGraph(graph, {
      ...cleanPolicy,
      forbiddenPairs: [["app-shared-", "editor-controller-"]],
    });
    const pair = diagnostics.filter(
      (diagnostic) => diagnostic.kind === "forbidden-pair",
    );
    expect(pair).toHaveLength(1);
    expect(pair[0]?.message).toContain(
      "app-shared-11111111.js <- mid-22222222.js <- editor-controller-33333333.js",
    );
  });

  it("reports missing static targets reached from the entry", () => {
    const graph = graphOf(
      {
        "index-11111111.js": ["ghost-99999999.js"],
      },
      { entry: "index-11111111.js" },
    );
    const diagnostics = checkChunkGraph(graph, cleanPolicy);
    const missing = diagnostics.filter(
      (diagnostic) => diagnostic.kind === "missing-target",
    );
    expect(missing).toHaveLength(1);
    expect(missing[0]?.message).toBe(
      "missing static target: index-11111111.js <- ghost-99999999.js",
    );
  });
});

describe("checkChunkGraph ceilings", () => {
  it("fails a band over its ceiling and passes at it", () => {
    const graph = graphOf(
      {
        "ui-core-11111111.js": [],
        "ui-core-22222222.js": [],
      },
      {
        sizes: {
          "ui-core-11111111.js": 60,
          "ui-core-22222222.js": 50,
        },
      },
    );
    const over = checkChunkGraph(graph, {
      ...cleanPolicy,
      bandCeilings: [["ui-core", 100]],
    });
    expect(
      over.filter((diagnostic) => diagnostic.kind === "band-ceiling"),
    ).toHaveLength(1);
    const at = checkChunkGraph(graph, {
      ...cleanPolicy,
      bandCeilings: [["ui-core", 110]],
    });
    expect(at).toEqual([]);
  });

  it("fails an entry over its byte ceiling", () => {
    const graph = graphOf(
      { "index-11111111.js": [] },
      { entry: "index-11111111.js", sizes: { "index-11111111.js": 900 } },
    );
    const diagnostics = checkChunkGraph(graph, {
      ...cleanPolicy,
      entryByteCeiling: 800,
    });
    expect(
      diagnostics.filter((diagnostic) => diagnostic.kind === "entry-ceiling"),
    ).toHaveLength(1);
  });
});

describe("checkChunkGraph SCC baseline ratchet", () => {
  const cyclic = (hashA: string, hashB: string) =>
    graphOf({
      [`a-${hashA}.js`]: [`b-${hashB}.js`],
      [`b-${hashB}.js`]: [`a-${hashA}.js`],
      "index-11111111.js": [`a-${hashA}.js`],
    });

  it("passes a cycle whose normalized members match the baseline", () => {
    const diagnostics = checkChunkGraph(cyclic("AAAA1111", "BBBB2222"), {
      ...cleanPolicy,
      sccBaseline: [["a", "b"]],
    });
    expect(diagnostics).toEqual([]);
  });

  it("matches baselines across different build hashes", () => {
    const first = checkChunkGraph(cyclic("AAAA1111", "BBBB2222"), {
      ...cleanPolicy,
      sccBaseline: [["a", "b"]],
    });
    const second = checkChunkGraph(cyclic("ZZZZ9999", "YYYY8888"), {
      ...cleanPolicy,
      sccBaseline: [["a", "b"]],
    });
    expect(first).toEqual([]);
    expect(second).toEqual([]);
  });

  it("fails a cycle that grew past its baseline set", () => {
    const graph = graphOf({
      "a-11111111.js": ["b-22222222.js"],
      "b-22222222.js": ["c-33333333.js"],
      "c-33333333.js": ["a-11111111.js"],
    });
    const diagnostics = checkChunkGraph(graph, {
      ...cleanPolicy,
      sccBaseline: [["a", "b"]],
    });
    const grown = diagnostics.filter(
      (diagnostic) => diagnostic.kind === "scc-grown",
    );
    expect(grown).toHaveLength(1);
    expect(grown[0]?.severity).toBe("error");
    expect(grown[0]?.members).toEqual(["a", "b", "c"]);
  });

  it("fails a cycle with no baseline entry", () => {
    const diagnostics = checkChunkGraph(cyclic("AAAA1111", "BBBB2222"), {
      ...cleanPolicy,
      sccBaseline: [["x", "y"]],
    });
    expect(
      diagnostics.filter((diagnostic) => diagnostic.kind === "scc-new"),
    ).toHaveLength(1);
    expect(
      diagnostics.filter((diagnostic) => diagnostic.severity === "error"),
    ).toHaveLength(1);
  });

  it("passes a shrunk cycle with a hint diagnostic, not an error", () => {
    const graph = graphOf({
      "a-11111111.js": ["b-22222222.js"],
      "b-22222222.js": ["a-11111111.js"],
    });
    const diagnostics = checkChunkGraph(graph, {
      ...cleanPolicy,
      sccBaseline: [["a", "b", "c"]],
    });
    expect(
      diagnostics.filter((diagnostic) => diagnostic.severity === "error"),
    ).toEqual([]);
    const hints = diagnostics.filter(
      (diagnostic) => diagnostic.kind === "scc-shrunk",
    );
    expect(hints).toHaveLength(1);
    expect(hints[0]?.severity).toBe("hint");
  });

  it("hints when a baseline cycle disappears entirely", () => {
    const graph = graphOf({ "index-11111111.js": [] });
    const diagnostics = checkChunkGraph(graph, {
      ...cleanPolicy,
      sccBaseline: [["a", "b"]],
    });
    expect(
      diagnostics.filter((diagnostic) => diagnostic.severity === "error"),
    ).toEqual([]);
    expect(
      diagnostics.filter(
        (diagnostic) => diagnostic.kind === "scc-baseline-missing",
      ),
    ).toHaveLength(1);
  });

  it("treats a self-loop as a cycle", () => {
    const graph = graphOf({
      "a-11111111.js": ["a-11111111.js"],
    });
    const diagnostics = checkChunkGraph(graph, cleanPolicy);
    expect(
      diagnostics.filter((diagnostic) => diagnostic.kind === "scc-new"),
    ).toHaveLength(1);
  });

  it("fails the stale-cycle shape: app-shared <-> editor-controller", () => {
    // The packaged TDZ cycle behind the pre-fix stale bundle: app-shared
    // reaches editor-controller statically and the edge closes back.
    const graph = graphOf(
      {
        "app-shared-11111111.js": ["editor-controller-22222222.js"],
        "editor-controller-22222222.js": ["app-shared-11111111.js"],
        "index-33333333.js": ["app-shared-11111111.js"],
      },
      { entry: "index-33333333.js" },
    );
    const diagnostics = checkChunkGraph(graph, {
      ...cleanPolicy,
      forbiddenPairs: [["app-shared-", "editor-controller-"]],
      sccBaseline: [],
    });
    const errors = diagnostics.filter(
      (diagnostic) => diagnostic.severity === "error",
    );
    expect(errors.map((diagnostic) => diagnostic.kind)).toContain(
      "forbidden-pair",
    );
    expect(errors.map((diagnostic) => diagnostic.kind)).toContain("scc-new");
    const cycle = errors.find((diagnostic) => diagnostic.kind === "scc-new");
    expect(cycle?.members).toEqual(["app-shared", "editor-controller"]);
  });
});

describe("parseEmittedGraph", () => {
  const tempDirs: string[] = [];
  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("parses entry, static edges, and sizes from a fixture dist", () => {
    const assets = mkdtempSync(path.join(tmpdir(), "chunk-graph-"));
    tempDirs.push(assets);
    mkdirSync(assets, { recursive: true });
    writeFileSync(
      path.join(assets, "index-AbC12345.js"),
      'import{x}from"./app-shared-AbC12345.js";import"./early-ipc-AbC12345.js";const lazy=import(`./lazy-${"x"}.js`);',
    );
    writeFileSync(
      path.join(assets, "app-shared-AbC12345.js"),
      'export const x=1;import"./react-vendor-AbC12345.js";',
    );
    writeFileSync(path.join(assets, "early-ipc-AbC12345.js"), "");
    writeFileSync(path.join(assets, "react-vendor-AbC12345.js"), "");
    writeFileSync(path.join(assets, "notes.txt"), "ignored");
    const html =
      '<script type="module" crossorigin src="./assets/index-AbC12345.js"></script>';
    const graph = parseEmittedGraph(assets, html);
    expect(graph.entry).toBe("index-AbC12345.js");
    expect(graph.files).toEqual([
      "app-shared-AbC12345.js",
      "early-ipc-AbC12345.js",
      "index-AbC12345.js",
      "react-vendor-AbC12345.js",
    ]);
    expect(graph.edges.get("index-AbC12345.js")).toEqual([
      "app-shared-AbC12345.js",
      "early-ipc-AbC12345.js",
    ]);
    expect(graph.edges.get("app-shared-AbC12345.js")).toEqual([
      "react-vendor-AbC12345.js",
    ]);
    expect(graph.sizes.get("index-AbC12345.js")).toBeGreaterThan(0);
  });

  it("throws when the HTML has no entry script", () => {
    const assets = mkdtempSync(path.join(tmpdir(), "chunk-graph-"));
    tempDirs.push(assets);
    expect(() => parseEmittedGraph(assets, "<html></html>")).toThrow(
      "HTML entry script not found",
    );
  });
});
