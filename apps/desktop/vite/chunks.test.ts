// @vitest-environment node
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

import type { Plugin, UserConfig } from "vite";
import configExport from "../vite.config";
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
    ["/x/features/editor/lib/controller/controller.ts", "editor-controller"],
    ["/x/packages/editor/src/preview/live-preview.ts", "editor-controller"],
    ["/x/packages/views/src/index.ts", "editor-controller"],
    ["/x/packages/ui/src/index.ts", "app-shared"],
    ["/x/packages/utils/src/index.ts", "app-shared"],
    ["/x/node_modules/zustand/esm/index.mjs", "app-shared"],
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
    ["/x/node_modules/@xyflow/react/dist/index.js", "xyflow-vendor"],
    ["/x/node_modules/d3-scale/dist/d3-scale.js", "xyflow-vendor"],
    [
      "/x/node_modules/@excalidraw/mermaid-to-excalidraw/dist/index.js",
      "mermaid-vendor",
    ],
    ["/x/node_modules/mermaid/dist/mermaid.js", "mermaid-vendor"],
    ["/x/node_modules/@excalidraw/excalidraw/index.js", "excalidraw-vendor"],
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
    // dompurify is entry-graph vendor (editor-controller/mermaid import it):
    // it moved from the deleted ui-vendor bucket into app-shared.
    ["/x/node_modules/dompurify/dist/purify.js", "app-shared"],
    // @ui-sdk bands from emitted module lists (#393 audit): shell basics +
    // shared popup/use-primitive engines + menu vendor are ui-core (menu merged
    // in: a separate ui-menu chunk evaluated before ui-core in a chunk cycle
    // and crashed packaged boot — see manualChunks.ts); select/popover/dialog/calendar vendor is the
    // lazy ui-popup band. Slider/tabs/accordion/scroll-area vendor and the
    // sheet/motion engine stay automatic (load with their lazy features).
    ["/x/node_modules/@ui-sdk/react/dist/button.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/react/dist/tooltip.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/react/dist/popup.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/react/dist/use-primitive.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/react/dist/menu.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/react/dist/select.js", "ui-popup"],
    ["/x/node_modules/@ui-sdk/react/dist/popover.js", "ui-popup"],
    ["/x/node_modules/@ui-sdk/react/dist/dialog.js", "ui-popup"],
    ["/x/node_modules/@ui-sdk/react/dist/calendar.js", "ui-popup"],
    ["/x/node_modules/@ui-sdk/react/dist/scroll-area.js", undefined],
    // Future-adapter pre-registration (#404, spec §6.1–§6.6): toggle/progress/
    // label are shell-band ui-core; segmented-control/alert-dialog are lazy
    // ui-popup (alert-dialog core already lives under components/dialog/);
    // autocomplete/combobox form the new lazy ui-list band. React textarea
    // deliberately stays automatic (lazy consumers, §6.6); its core input
    // primitive is already ui-core via components/input/.
    ["/x/node_modules/@ui-sdk/react/dist/toggle.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/react/dist/progress.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/react/dist/label.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/react/dist/textarea.js", undefined],
    ["/x/node_modules/@ui-sdk/react/dist/segmented-control.js", "ui-popup"],
    ["/x/node_modules/@ui-sdk/react/dist/alert-dialog.js", "ui-popup"],
    ["/x/node_modules/@ui-sdk/react/dist/autocomplete.js", "ui-list"],
    ["/x/node_modules/@ui-sdk/react/dist/combobox.js", "ui-list"],
    ["/x/node_modules/@ui-sdk/core/dist/components/button/button.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/tooltip/tooltip.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/menu/menu.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/select/select.js", "ui-popup"],
    ["/x/node_modules/@ui-sdk/core/dist/components/calendar/calendar.js", "ui-popup"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/kernel/primitive.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/popups/popup.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/popups/create-popup.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/popups/safe-area.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-presentation.js", undefined],
    ["/x/node_modules/@ui-sdk/core/dist/components/toggle/toggle.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/progress/progress.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/label/label.js", "ui-core"],
    ["/x/node_modules/@ui-sdk/core/dist/components/segmented-control/segmented-control.js", "ui-popup"],
    ["/x/node_modules/@ui-sdk/core/dist/components/dialog/alert-dialog.js", "ui-popup"],
    ["/x/node_modules/@ui-sdk/core/dist/components/autocomplete/autocomplete.js", "ui-list"],
    ["/x/node_modules/@ui-sdk/core/dist/components/combobox/combobox.js", "ui-list"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/lists/listbox.js", "ui-popup"],
    ["/x/node_modules/@ui-sdk/core/dist/foundation/date/plain-date.js", "ui-popup"],
    ["/x/node_modules/@tanstack/react-router/dist/index.js", "tanstack-vendor"],
    ["/x/node_modules/tiny-invariant/dist/tiny-invariant.js", "tanstack-vendor"],
    ["/x/packages/graph/src/renderer/sim.ts", "index"],
    ["/x/features/tags/components/TagsView.tsx", "Tags"],
    ["/x/features/bases/components/BasesView.tsx", "index"],
    ["/x/features/vault/components/OutgoingLinks.tsx", "OutgoingLinks"],
    ["/x/features/vault/components/Backlinks.tsx", "Backlinks"],
    ["/x/shared/hooks/useOutgoingLinks.ts", "OutgoingLinks"],
    ["/x/shared/hooks/useBacklinks.ts", "Backlinks"],
    ["/vault/Basalt/apps/desktop/src/renderer/main.tsx", undefined],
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
      "xyflow-vendor",
      "excalidraw-vendor",
      "ui-core",
      "ui-popup",
      "ui-list",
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

  it("pre-bundles every future-adapter @ui-sdk/react subpath in dev", async () => {
    const config = await productionConfig();
    const include = (config.optimizeDeps?.include ?? []) as unknown[];
    for (const subpath of [
      "@ui-sdk/react/alert-dialog",
      "@ui-sdk/react/autocomplete",
      "@ui-sdk/react/combobox",
      "@ui-sdk/react/label",
      "@ui-sdk/react/progress",
      "@ui-sdk/react/segmented-control",
      "@ui-sdk/react/textarea",
      "@ui-sdk/react/toggle",
    ]) {
      expect(include).toContain(subpath);
    }
  });
});

// The suite is invoked from the repo root (root vitest config / bounded check).
const rendererDist = path.resolve(process.cwd(), "apps/desktop/dist/renderer");
// Rollup baseline: 702,956 bytes. Allow ~7% for engine-driven codegen drift.
const entryByteCeiling = 750_000;
const namedBuckets = [
  "vite-preload",
  "early-ipc",
  "react-vendor",
  "editor-controller",
  "app-shared",
  "codemirror-vendor",
  "xyflow-vendor",
  "excalidraw-vendor",
  "ui-core",
  "ui-popup",
  "ui-list",
  "tanstack-vendor",
];

// Per-band ceilings (#393; ADR-0130): measured post-re-cut sizes from production
// renderer builds (#393 report), plus modest
// headroom for engine codegen drift. ui-core superseded automatic popup-
// (71,448) + use-primitive- (39,944) + button/tooltip/checkbox/input/switch/
// separator vendor chunks; ui-popup superseded select-/dialog-/calendar-
// vendor; excalidraw-vendor absorbed the radix/floating modules (+72,811
// over its pre-cut 3,996,825) from the old 98,990-byte ui-vendor bucket,
// whose dompurify remainder moved to app-shared. A ceiling breach means a
// band absorbed a new primitive — re-measure and justify here, do not
// just raise. [measured: T26 production renderer build]
const bandByteCeilings: ReadonlyArray<readonly [string, number]> = [
  ["ui-core", 205_000], // measured 192,205 post-merge (was 156,503 + 36,434 ex-ui-menu);
  // menu merged in because a separate chunk cycled before ui-core at boot.
  ["ui-popup", 95_000], // measured 86,759 [measured: T26 production renderer build]
  // #404 sized this band for combobox alone (28,538); the autocomplete
  // adapter landed in T20 (#420) as the band's second intended member
  // (spec §6.5), so re-measured at 41,252 on the post-T18 production build. [measured: T26 production renderer build]
  ["ui-list", 48_000], // measured 41,252 (combobox + autocomplete) [measured: T26 production renderer build]
  ["excalidraw-vendor", 4_300_000], // measured 4,069,636 (pre-cut 3,996,825 + radix/floating) [measured: T26 production renderer build]
];

const rendererDistPresent = existsSync(`${rendererDist}/index.html`);
const ciRequiresRendererDist =
  process.env.CI !== undefined &&
  process.env.CI !== "" &&
  process.env.CI !== "false" &&
  process.env.CI !== "0";

/** Static-edge targets in one emitted chunk (binding and bare imports). */
function staticImportEdges(code: string): string[] {
  const targets: string[] = [];
  for (const match of code.matchAll(/from"\.\/([^"]+\.js)"/g)) {
    targets.push(match[1] ?? "");
  }
  for (const match of code.matchAll(/(?<![\w.])import"\.\/([^"]+\.js)"/g)) {
    targets.push(match[1] ?? "");
  }
  return targets;
}

describe.skipIf(!rendererDistPresent && !ciRequiresRendererDist)(
  "emitted renderer boundaries (needs a renderer build)",
  () => {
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
      const files = readdirSync(`${rendererDist}/assets`).filter((name) =>
        name.endsWith(".js"),
      );
      for (const bucket of namedBuckets) {
        expect(
          files.some((name) => name.startsWith(`${bucket}-`)),
          `${bucket} chunk`,
        ).toBe(true);
      }
    });

    it("keeps the entry chunk at or below the baseline ceiling", () => {
      const html = readFileSync(`${rendererDist}/index.html`, "utf8");
      const entry = html.match(/src="\.\/(assets\/index-[A-Za-z0-9_-]+\.js)"/)?.[1];
      expect(entry, "HTML entry script").toBeDefined();
      expect(statSync(`${rendererDist}/${entry ?? ""}`).size).toBeLessThanOrEqual(
        entryByteCeiling,
      );
    });

    it.each(bandByteCeilings)(
      "keeps the %s band at or below its ceiling",
      (band, ceiling) => {
        const files = readdirSync(`${rendererDist}/assets`).filter(
          (name) => name.startsWith(`${band}-`) && name.endsWith(".js"),
        );
        const total = files.reduce(
          (sum, name) => sum + statSync(`${rendererDist}/assets/${name}`).size,
          0,
        );
        expect(total, `${band} band (${files.join(", ")})`).toBeLessThanOrEqual(
          ceiling,
        );
      },
    );

    it("never preloads the lazy ui-popup/ui-list bands from the entry", () => {
      const html = readFileSync(`${rendererDist}/index.html`, "utf8");
      expect(html).not.toContain("ui-popup-");
      expect(html).not.toContain("ui-list-");
      const entry = html.match(/src="\.\/(assets\/index-[A-Za-z0-9_-]+\.js)"/)?.[1];
      const code = readFileSync(`${rendererDist}/${entry ?? ""}`, "utf8");
      // No static (binding or bare) entry import of a lazy popup/list band;
      // dynamic import() of lazy features may reference it only through
      // their own adapter chunks, exactly as select/dialog/calendar
      // vendor chunks behaved before the re-cut.
      expect(code).not.toMatch(
        /(?:import\{[^}]*\}from|import|;)["']\.\/(?:ui-popup|ui-list)-/,
      );
      expect(code).not.toMatch(/from"\.\/(?:ui-popup|ui-list)-/);
    });

    // Transitive static closure (spec §4.6): lazy bands must stay out of the
    // entry graph even through intermediate chunks. Dynamic import() and
    // __vite__mapDeps references are not static edges.
    it.each(["xyflow-vendor-", "ui-popup-"])(
      "keeps %s out of the entry static closure",
      (prefix) => {
        const assets = `${rendererDist}/assets`;
        const files = readdirSync(assets);
        // Sanity: the band is emitted at all, so its absence from the
        // closure is severance, not a missing chunk.
        expect(
          files.some(
            (name) => name.startsWith(prefix) && name.endsWith(".js"),
          ),
          `${prefix} chunk emitted`,
        ).toBe(true);
        const html = readFileSync(`${rendererDist}/index.html`, "utf8");
        expect(html).not.toContain("xyflow-vendor-");
        expect(html).not.toContain("ui-popup-");
        const entry = html.match(
          /src="\.\/(assets\/index-[A-Za-z0-9_-]+\.js)"/,
        )?.[1];
        expect(entry, "HTML entry script").toBeDefined();
        const entryFile = path.basename(entry ?? "");

        const parent = new Map<string, string | null>([[entryFile, null]]);
        const queue = [entryFile];
        const missing: string[] = [];
        const chainOf = (file: string): string => {
          const chain: string[] = [];
          let current: string | null = file;
          while (current) {
            chain.unshift(current);
            current = parent.get(current) ?? null;
          }
          return chain.join(" <- ");
        };
        while (queue.length > 0) {
          const current = queue.shift() ?? "";
          const filePath = `${assets}/${current}`;
          if (!existsSync(filePath)) {
            missing.push(chainOf(current));
            continue;
          }
          for (const target of staticImportEdges(readFileSync(filePath, "utf8"))) {
            if (!parent.has(target)) {
              parent.set(target, current);
              queue.push(target);
            }
          }
        }
        expect(missing, `missing static targets: ${missing.join("; ")}`).toEqual(
          [],
        );
        const offender = [...parent.keys()].find((file) =>
          new RegExp("^(xyflow-vendor|ui-popup)-.*\\.js$").test(file) &&
          file.startsWith(prefix),
        );
        expect(
          offender,
          offender
            ? `static chain to ${prefix}: ${chainOf(offender)}`
            : `no ${prefix} in static closure`,
        ).toBeUndefined();
      },
    );

    // Chunk-cycle guard: app-shared evaluates early (the pure barrel band);
    // a static edge from it into editor-controller closes the packaged TDZ
    // cycle that crashed boot (#393/#484). BFS its static closure.
    it("keeps editor-controller out of every app-shared static closure", () => {
      const assets = `${rendererDist}/assets`;
      const files = readdirSync(assets).filter((name) => name.endsWith(".js"));
      const shared = files.filter((name) => name.startsWith("app-shared-"));
      // Sanity: both bands are emitted, so absence is severance, not a
      // missing chunk.
      expect(shared.length, "app-shared chunk emitted").toBeGreaterThan(0);
      expect(
        files.some((name) => name.startsWith("editor-controller-")),
        "editor-controller chunk emitted",
      ).toBe(true);

      const parent = new Map<string, string | null>(
        shared.map((file) => [file, null] as const),
      );
      const queue = [...shared];
      const chainOf = (file: string): string => {
        const chain: string[] = [];
        let current: string | null = file;
        while (current) {
          chain.unshift(current);
          current = parent.get(current) ?? null;
        }
        return chain.join(" <- ");
      };
      while (queue.length > 0) {
        const current = queue.shift() ?? "";
        const filePath = `${assets}/${current}`;
        if (!existsSync(filePath)) continue;
        for (const target of staticImportEdges(
          readFileSync(filePath, "utf8"),
        )) {
          if (!parent.has(target)) {
            parent.set(target, current);
            queue.push(target);
          }
        }
      }
      const offender = [...parent.keys()].find((file) =>
        /^editor-controller-.*\.js$/.test(file),
      );
      expect(
        offender,
        offender
          ? `static chain app-shared -> editor-controller: ${chainOf(offender)}`
          : "no editor-controller in app-shared static closure",
      ).toBeUndefined();
    });

    it("ships no dev/bench registration in the production bundle", () => {
      const assets = `${rendererDist}/assets`;
      const files = readdirSync(assets).filter((name) => name.endsWith(".js"));
      for (const file of files) {
        const code = readFileSync(`${assets}/${file}`, "utf8");
        expect(code, `${file} react probe`).not.toContain("__basaltCommitCount");
        expect(code, `${file} react hook tap`).not.toContain("__basaltHookTap");
        expect(code, `${file} agent tools`).not.toContain("__basaltAgent");
      }
    });
  },
);
