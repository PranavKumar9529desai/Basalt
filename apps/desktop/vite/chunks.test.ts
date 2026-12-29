// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import type { Plugin, UserConfig } from "vite";
import configExport from "../vite.config";
import {
  checkChunkGraph,
  parseEmittedGraph,
  type ChunkGraphDiagnostic,
  type ChunkGraphPolicy,
  type EmittedGraph,
} from "./chunkGraph";
import { chunkGroups } from "./manualChunks";

const require = createRequire(import.meta.url);

interface PackageIdentity {
  name: string;
  version: string;
}

function installed(packageName: string): PackageIdentity {
  // Modern packages do not export ./package.json; walk up from the resolved
  // entry to the nearest package.json instead.
  let dir = path.dirname(require.resolve(packageName));
  while (!existsSync(path.join(dir, "package.json"))) {
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return JSON.parse(
    readFileSync(path.join(dir, "package.json"), "utf8"),
  ) as PackageIdentity;
}

function major(packageName: string): number {
  return Number.parseInt(installed(packageName).version, 10);
}

function isPlugin(value: unknown): value is Plugin {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    typeof value.name === "string"
  );
}

async function namedPlugin(
  config: UserConfig,
  name: string,
): Promise<Plugin | undefined> {
  const resolved = await Promise.all(
    ((config.plugins ?? []) as unknown[]).flat(Infinity),
  );
  return resolved.find(
    (entry): entry is Plugin => isPlugin(entry) && entry.name === name,
  );
}

async function configFor(
  command: "build" | "serve",
  mode: string,
): Promise<UserConfig> {
  if (typeof configExport !== "function") return configExport;
  return configExport({
    command,
    mode,
    isSsrBuild: false,
    isPreview: false,
  });
}

function productionConfig(): Promise<UserConfig> {
  return configFor("build", "production");
}

interface ChunkGroup {
  name: string;
  test: string | RegExp;
  priority: number;
}

/** The group Rolldown would capture first: higher priority wins. */
function groupFor(id: string): string | undefined {
  const matching = chunkGroups
    .filter((group: ChunkGroup) =>
      typeof group.test === "string"
        ? id.includes(group.test)
        : group.test.test(id),
    )
    .sort((a, b) => b.priority - a.priority);
  return matching[0]?.name;
}

describe("renderer bundler engine", () => {
  it("resolves `vite` to the Vite 8 distribution", () => {
    expect(installed("vite").name).toBe("vite");
    expect(major("vite")).toBe(8);
  });

  it("uses the React plugin generation built for Vite 8", () => {
    expect(major("@vitejs/plugin-react")).toBe(6);
    const pluginReact = require("@vitejs/plugin-react") as {
      reactCompilerPreset?: unknown;
    };
    expect(typeof pluginReact.reactCompilerPreset).toBe("function");
  });

  it("installs the Babel bridge the compiler preset needs", () => {
    expect(installed("@rolldown/plugin-babel").name).toBe(
      "@rolldown/plugin-babel",
    );
  });
});

describe("manual chunk boundaries", () => {
  const cases: ReadonlyArray<readonly [string, string | undefined]> = [
    ["/vault/Basalt/apps/desktop/src/renderer/earlyIpc.ts", "early-ipc"],
    ["C:\\vault\\Basalt\\apps\\desktop\\src\\renderer\\earlyIpc.ts", "early-ipc"],
    ["/x/packages/platform/src/index.ts", "early-ipc"],
    ["/x/vite/preload-helper", "vite-preload"],
    ["/x/features/editor/lib/controller/controller.ts", undefined],
    ["/x/packages/editor/src/preview/live-preview.ts", "editor-controller"],
    ["/x/packages/ui/src/index.ts", "app-shared"],
    ["/x/packages/utils/src/index.ts", "app-shared"],
    ["/x/packages/utils/src/pure.ts", "app-shared"],
    // pure/index re-exports the task modules; grouping them with pure keeps
    // app-shared->editor-controller from closing a cycle (packaged TDZ).
    ["/x/packages/editor/src/lib/task-line.ts", "app-shared"],
    ["/x/packages/editor/src/input/task-signifiers.ts", "app-shared"],
    ["/x/packages/editor/src/input/task-signifier-schema.ts", "app-shared"],
    ["/x/node_modules/react/index.js", "react-vendor"],
    ["/x/node_modules/scheduler/index.js", "react-vendor"],
    ["/x/node_modules/@codemirror/view/dist/index.js", "codemirror-vendor"],
    ["/x/node_modules/@lezer/common/dist/index.js", "codemirror-vendor"],
    ["/x/node_modules/@lezer/markdown/dist/index.js", "editor-controller"],
    ["/x/node_modules/@codemirror/lang-markdown/dist/index.js", "editor-controller"],
    // The other language wrappers stay lazy — pulling all of them into
    // editor-controller grew that bucket by ~650 kB in the Rolldown trial.
    ["/x/node_modules/@codemirror/lang-python/dist/index.js", undefined],
    // Split so the icon-policy scanner keeps its literal-ban gate on sources.
    [`/x/node_modules/@tabler/${"icons-react"}/dist/index.js`, "icons"],
    [
      "/x/node_modules/@excalidraw/mermaid-to-excalidraw/dist/index.js",
      "mermaid-vendor",
    ],
    ["/x/node_modules/mermaid/dist/mermaid.js", "mermaid-vendor"],
    ["/x/node_modules/@excalidraw/excalidraw/index.js", "excalidraw-vendor"],
    ["/x/node_modules/jotai/esm/react.mjs", "excalidraw-vendor"],
    ["/x/node_modules/react-remove-scroll/dist/es2015/UI.js", "excalidraw-vendor"],
    // #393 band re-cut: radix/floating emit ONLY as excalidraw's transitive
    // popover/tabs deps (73 + 5 modules in the baseline sourcemap build), so
    // they group with excalidraw — never the entry bands. @base-ui and the
    // npm tabbable/reselect packages emitted zero modules (only @base-ui
    // depended on tabbable/reselect): dead alternatives, now ungrouped.
    ["/x/node_modules/@radix-ui/react-popover/dist/index.js", "excalidraw-vendor"],
    ["/x/node_modules/@floating-ui/react-dom/dist/index.js", "excalidraw-vendor"],
    ["/x/node_modules/@base-ui/react/button/dist/index.js", undefined],
    ["/x/node_modules/tabbable/dist/index.esm.js", undefined],
    ["/x/node_modules/reselect/dist/reselect.js", undefined],
    // dompurify is only needed by lazy editor-controller/mermaid preview paths,
    // not the eager boot entry.
    ["/x/node_modules/dompurify/dist/purify.js", undefined],
    ["/x/node_modules/@ui-sdk/core/dist/components/button/button.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/tooltip/tooltip.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/menu/menu.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/select/select.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/calendar/calendar.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/kernel/primitive.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/popups/popup.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/popups/create-popup.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/popups/safe-area.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-presentation.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/toggle/toggle.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/progress/progress.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/label/label.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/segmented-control/segmented-control.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/dialog/alert-dialog.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/autocomplete/autocomplete.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/combobox/combobox.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/lists/listbox.js", "ui-sdk-core"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/date/plain-date.js", "ui-sdk-core"],
    ["/x/node_modules/@tanstack/virtual-core/dist/index.js", "tanstack-vendor"],
    ["/x/packages/graph/src/renderer/sim.ts", undefined],
    ["/x/features/tags/components/TagsView.native.ts", undefined],
    ["/x/features/bases/components/native/basesView.ts", undefined],
    ["/x/features/vault/components/OutgoingLinksRows.native.ts", undefined],
    ["/x/features/vault/components/BacklinksRows.native.ts", undefined],
    ["/x/features/tags/lib/tagRowsModel.ts", undefined],
    ["/x/features/vault/lib/backlinkRows.ts", undefined],
    ["/vault/Basalt/apps/desktop/src/renderer/main.ts", undefined],
  ];

  it.each(cases)("maps %s to %s", (id, expected) => {
    expect(groupFor(id)).toBe(expected);
  });

  it("keeps the @workspace/ui barrel utility-only", () => {
    const barrel = readFileSync(
      path.resolve(process.cwd(), "packages/ui/src/index.ts"),
      "utf8",
    );
    // The barrel anchors the app-shared chunk. A component re-export pulls that
    // component's chunk into app-shared's evaluation graph; Button imports
    // `cva` back from app-shared and calls it before initialization (#330).
    expect(barrel).not.toMatch(/\bfrom\s+"\.\/components\//);
  });
});

describe("renderer production config", () => {
  it("uses the replacement grouping API with no deprecated shim", async () => {
    const config = await productionConfig();
    const build = config.build ?? {};
    expect(build.rollupOptions).toBeUndefined();

    const output = (
      build as { rolldownOptions?: { output?: Record<string, unknown> } }
    ).rolldownOptions?.output;
    expect(output?.advancedChunks).toBeUndefined();
    expect(output?.manualChunks).toBeUndefined();

    const splitting = output?.codeSplitting as
      | { includeDependenciesRecursively?: boolean; groups?: ChunkGroup[] }
      | undefined;
    expect(splitting).toBeDefined();
    expect(splitting?.includeDependenciesRecursively).toBe(false);
    for (const name of [
      "vite-preload",
      "early-ipc",
      "react-vendor",
      "editor-controller",
      "app-shared",
      "codemirror-vendor",
      "excalidraw-vendor",
      "ui-sdk-core",
      "tanstack-vendor",
    ]) {
      expect(splitting?.groups?.map((group) => group.name)).toContain(name);
    }
    // esbuild's `drop` became an Oxc minifier option in Vite 8.
    expect(output?.minify).toEqual({
      compress: { dropConsole: true, dropDebugger: true },
    });
  });

  it("registers the React Compiler through the preset", async () => {
    const config = await productionConfig();
    const bridge = await namedPlugin(config, "@rolldown/plugin-babel");
    expect(bridge).toBeDefined();
    // The preset declares the compiler runtime as an optimizer include; the
    // bridge collects it from the preset in its `config` hook.
    const wired = bridge as unknown as {
      config?: () => { optimizeDeps?: { include?: string[] } };
    };
    expect(wired.config?.().optimizeDeps?.include).toContain(
      "react/compiler-runtime",
    );
  });

  it("leaves dev/bench registration out of stock production", async () => {
    const config = await productionConfig();
    expect(
      (config.define as Record<string, unknown> | undefined)?.__VITE_BENCH__,
    ).toBe("false");
    expect(await namedPlugin(config, "inject-react-probe-entry")).toBeUndefined();
    expect(await namedPlugin(config, "debug-chunk-edges")).toBeUndefined();
  });

  it("still registers the probe in dev and bench builds", async () => {
    const dev = await configFor("serve", "development");
    expect(await namedPlugin(dev, "inject-react-probe-entry")).toBeDefined();

    const previous = process.env.VITE_BENCH;
    process.env.VITE_BENCH = "1";
    try {
      const bench = await configFor("build", "production");
      expect(await namedPlugin(bench, "inject-react-probe-entry")).toBeDefined();
      expect(
        (bench.define as Record<string, unknown> | undefined)?.__VITE_BENCH__,
      ).toBe("true");
    } finally {
      if (previous === undefined) delete process.env.VITE_BENCH;
      else process.env.VITE_BENCH = previous;
    }
  });

  it("keeps removed React adapter packages out of first-party manifests", () => {
    for (const file of [
      "package.json",
      "apps/desktop/package.json",
      ...readdirSync("packages").map((entry) => `packages/${entry}/package.json`),
    ]) {
      if (!existsSync(file)) continue;
      const manifest = JSON.parse(readFileSync(file, "utf8")) as Record<
        string,
        unknown
      >;
      for (const section of [
        "dependencies",
        "devDependencies",
        "peerDependencies",
        "optionalDependencies",
      ]) {
        const deps = (manifest[section] ?? {}) as Record<string, unknown>;
        expect(Object.keys(deps), `${file} ${section}`).not.toContain(
          "@ui-sdk/react",
        );
      }
    }
  });
});

// The suite is invoked from the repo root (root vitest config / bounded check).
const rendererDist = path.resolve(process.cwd(), "apps/desktop/dist/renderer");
// Stage 2 entry baseline (pure imperative `main.ts` -> `BasaltHost`):
// measured 86,165 bytes on #626 production renderer build (down from 702,956).
const entryByteCeiling = 100_000;
const entryClosureByteCeiling = 300_000; // measured ~258 kB after 969d0a49f app-shared diet
const namedBuckets = [
  "vite-preload",
  "early-ipc",
  "react-vendor",
  "editor-controller",
  "app-shared",
  "vault-boot",
  "codemirror-vendor",
  "excalidraw-vendor",
  "ui-sdk-core",
  "tanstack-vendor",
];

// Per-band ceilings for the remaining Stage 4 lazy vendor bands.
const bandByteCeilings: ReadonlyArray<readonly [string, number]> = [
  ["ui-sdk-core", 420_000], // measured 392,491 (pure @ui-sdk/core engine)
  ["excalidraw-vendor", 4_300_000], // measured 4,058,299
];

const rendererDistPresent = existsSync(`${rendererDist}/index.html`);
const ciRequiresRendererDist =
  process.env.CI !== undefined &&
  process.env.CI !== "" &&
  process.env.CI !== "false" &&
  process.env.CI !== "0";

// Chunk-cycle baseline (normalized member sets), cut from a fresh
// production renderer build. Regenerate after `bun run build:renderer`
// with `bun apps/desktop/vite/gen-chunk-baseline.ts`; member-name
// normalization is defined in ./chunkGraph.
const sccBaseline: string[][] = (
  JSON.parse(
    readFileSync(
      path.resolve(process.cwd(), "apps/desktop/vite/chunkSccBaseline.json"),
      "utf8",
    ),
  ) as { sccs: string[][] }
).sccs;

const chunkPolicy: ChunkGraphPolicy = {
  entryForbiddenPrefixes: [
    "react-vendor-",
    "editor-controller-",
    "codemirror-vendor-",
    "mermaid-vendor-",
    "excalidraw-vendor-",
    "ui-sdk-core-",
  ],
  forbiddenPairs: [
    ["app-shared-", "editor-controller-"],
    ["app-shared-", "react-vendor-"],
  ],
  forbiddenChunkNames: [
    ["hostVaultLoader", "calendar"],
    ["hostVaultLoader", "bases"],
    ["hostVaultLoader", "canvas"],
    ["hostVaultLoader", "settings"],
    ["hostVaultLoader", "search"],
    ["hostVaultLoader", "tags"],
    ["hostVaultLoader", "bookmarks"],
    ["hostVaultLoader", "vault"],
    ["hostVaultLoader", "ui-sdk-core"],
    ["hostVaultLoader", "editor"],
    ["hostVaultLoader", "editor-controller"],
    ["hostVaultLoader", "codemirror-vendor"],
    ["hostVaultLoader", "react-vendor"],
    ["hostVaultLoader", "mermaid-vendor"],
    ["hostVaultLoader", "excalidraw-vendor"],
  ],
  bandCeilings: bandByteCeilings,
  entryByteCeiling,
  sccBaseline,
};

let emittedGraph: EmittedGraph | undefined;
let emittedDiagnostics: ChunkGraphDiagnostic[] = [];

function errorsOfKind(
  kind: ChunkGraphDiagnostic["kind"],
): ChunkGraphDiagnostic[] {
  return emittedDiagnostics.filter(
    (diagnostic) =>
      diagnostic.severity === "error" && diagnostic.kind === kind,
  );
}

describe.skipIf(!rendererDistPresent && !ciRequiresRendererDist)(
  "emitted renderer boundaries (needs a renderer build)",
  () => {
    beforeAll(() => {
      if (!rendererDistPresent) return;
      const html = readFileSync(`${rendererDist}/index.html`, "utf8");
      emittedGraph = parseEmittedGraph(`${rendererDist}/assets`, html);
      emittedDiagnostics = checkChunkGraph(emittedGraph, chunkPolicy);
    });

    it("is present when CI requires a renderer build", () => {
      // Fail-not-skip under CI: a missing dist there is a broken pipeline,
      // not a reason to skip the emitted-boundary assertions.
      if (ciRequiresRendererDist) {
        expect(
          rendererDistPresent,
          "apps/desktop/dist/renderer build under CI",
        ).toBe(true);
      }
    });

    it("emits the preload helper and every hand-tuned bucket", () => {
      const files = emittedGraph?.files ?? [];
      for (const bucket of namedBuckets) {
        expect(
          files.some((name) => name.startsWith(`${bucket}-`)),
          `${bucket} chunk`,
        ).toBe(true);
      }
    });

    it("keeps the entry chunk at or below the baseline ceiling", () => {
      expect(emittedGraph?.entry, "HTML entry script").toBeDefined();
      expect(
        emittedGraph?.sizes.get(emittedGraph.entry) ?? 0,
      ).toBeLessThanOrEqual(entryByteCeiling);
    });

    it.each(bandByteCeilings)(
      "keeps the %s band at or below its ceiling",
      (band, ceiling) => {
        const files = (emittedGraph?.files ?? []).filter((name) =>
          name.startsWith(`${band}-`),
        );
        const total = files.reduce(
          (sum, name) => sum + (emittedGraph?.sizes.get(name) ?? 0),
          0,
        );
        expect(total, `${band} band (${files.join(", ")})`).toBeLessThanOrEqual(
          ceiling,
        );
      },
    );


    // Transitive static closure (spec §4.6): lazy bands stay out of the
    // entry graph even through intermediate chunks. Dynamic import() and
    // __vite__mapDeps references are not static edges. The policy checker
    // BFS-walks the parsed graph and reports the entry-reachable chain.
    it.each(chunkPolicy.entryForbiddenPrefixes)(
      "keeps %s out of the entry static closure",
      (prefix) => {
        const files = emittedGraph?.files ?? [];
        // Sanity: the band is emitted at all, so its absence from the
        // closure is severance, not a missing chunk.
        expect(
          files.some(
            (name) => name.startsWith(prefix) && name.endsWith(".js"),
          ),
          `${prefix} chunk emitted`,
        ).toBe(true);
        expect(emittedGraph?.entry, "HTML entry script").toBeDefined();
        const offender = errorsOfKind("entry-forbidden").find(
          (diagnostic) =>
            diagnostic.chain !== undefined &&
            diagnostic.message.startsWith(`static chain to ${prefix}:`),
        );
        expect(
          offender,
          offender?.message ?? `no ${prefix} in static closure`,
        ).toBeUndefined();
      },
    );

    it("has no missing static targets in the entry closure", () => {
      const missing = errorsOfKind("missing-target");
      expect(
        missing,
        missing.length > 0
          ? `missing static targets: ${missing.map((diagnostic) => diagnostic.chain).join("; ")}`
          : "no missing static targets",
      ).toEqual([]);
    });

    // Desktop `app://` fetches are local IPC round-trips, not CDN waves:
    // keep boot closures coarse (entry: index/app-shared/early-ipc plus runtime
    // helpers; Phase-A vault boot: those plus hostVaultLoader/vault-boot).
    it("keeps boot static closures coarse", () => {
      const closure = (start: string): string[] => {
        const seen = new Set([start]);
        const queue = [start];
        while (queue.length > 0) {
          const current = queue.shift() ?? "";
          for (const next of emittedGraph?.edges.get(current) ?? []) {
            if (seen.has(next)) continue;
            seen.add(next);
            queue.push(next);
          }
        }
        return [...seen].sort();
      };
      const entry = emittedGraph?.entry;
      expect(entry, "HTML entry script").toBeDefined();
      if (!entry) return;
      const entryFiles = closure(entry);
      expect(
        entryFiles.length,
        `entry closure (${entryFiles.length} files): ${entryFiles.join(", ")}`,
      ).toBeLessThanOrEqual(5);
      const entryClosureBytes = entryFiles.reduce(
        (sum, name) => sum + (emittedGraph?.sizes.get(name) ?? 0),
        0,
      );
      expect(
        entryClosureBytes,
        `entry closure bytes (${entryClosureBytes}): ${entryFiles.join(", ")}`,
      ).toBeLessThanOrEqual(entryClosureByteCeiling);

      const loader = (emittedGraph?.files ?? []).find((name) =>
        name.startsWith("hostVaultLoader-"),
      );
      expect(loader, "hostVaultLoader chunk").toBeDefined();
      if (!loader) return;
      const loaderFiles = closure(loader);
      expect(
        loaderFiles.length,
        `hostVaultLoader closure (${loaderFiles.length} files): ${loaderFiles.join(", ")}`,
      ).toBeLessThanOrEqual(7);
    });

    // Chunk-cycle guard: app-shared evaluates early (the pure barrel band);
    // a static edge from it into editor-controller closes the packaged TDZ
    // cycle that crashed boot (#393/#484). The policy checker BFS-walks
    // every app-shared closure and reports the chain.
    it("keeps editor-controller out of every app-shared static closure", () => {
      const files = emittedGraph?.files ?? [];
      const shared = files.filter((name) => name.startsWith("app-shared-"));
      // Sanity: both bands are emitted, so absence is severance, not a
      // missing chunk.
      expect(shared.length, "app-shared chunk emitted").toBeGreaterThan(0);
      expect(
        files.some((name) => name.startsWith("editor-controller-")),
        "editor-controller chunk emitted",
      ).toBe(true);
      const offender = errorsOfKind("forbidden-pair").find((diagnostic) =>
        diagnostic.message.startsWith(
          "static chain app-shared- -> editor-controller-:",
        ),
      );
      expect(
        offender,
        offender?.message ??
          "no editor-controller in app-shared static closure",
      ).toBeUndefined();
    });

    it("keeps heavy feature and vendor chunks out of hostVaultLoader static closure", () => {
      const files = emittedGraph?.files ?? [];
      expect(
        files.some((name) => name.startsWith("hostVaultLoader-")),
        "hostVaultLoader chunk emitted",
      ).toBe(true);
      const offenders = errorsOfKind("forbidden-pair").filter((diagnostic) =>
        diagnostic.message.startsWith("static chain hostVaultLoader -> "),
      );
      expect(
        offenders,
        offenders.map((diagnostic) => diagnostic.message).join("; "),
      ).toEqual([]);
    });

    // Cycle ratchet: the emitted SCC set matches the committed baseline
    // cut from a fresh build. New or grown cycles fail here; shrunk
    // cycles surface as hints in the umbrella assertion below.
    it("keeps emitted chunk cycles within the SCC baseline", () => {
      const failed = emittedDiagnostics.filter(
        (diagnostic) =>
          diagnostic.severity === "error" &&
          (diagnostic.kind === "scc-new" || diagnostic.kind === "scc-grown"),
      );
      expect(
        failed,
        failed.map((diagnostic) => diagnostic.message).join("; "),
      ).toEqual([]);
    });

    it("passes the full chunk graph policy", () => {
      const errors = emittedDiagnostics.filter(
        (diagnostic) => diagnostic.severity === "error",
      );
      expect(
        errors,
        errors.map((diagnostic) => diagnostic.message).join("; "),
      ).toEqual([]);
    });

    it("ships no dev/bench registration in the production bundle", () => {
      const assets = `${rendererDist}/assets`;
      const files = emittedGraph?.files ?? [];
      for (const file of files) {
        const code = readFileSync(`${assets}/${file}`, "utf8");
        expect(code, `${file} react probe`).not.toContain("__basaltCommitCount");
        expect(code, `${file} react hook tap`).not.toContain("__basaltHookTap");
        expect(code, `${file} agent tools`).not.toContain("__basaltAgent");
      }
    });
  },
);
