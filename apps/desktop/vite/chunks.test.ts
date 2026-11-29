import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { manualChunks } from "./manualChunks";

const require = createRequire(import.meta.url);

interface PackageIdentity {
  name: string;
  version: string;
}

function installedVite(): PackageIdentity {
  return require("vite/package.json") as PackageIdentity;
}

describe("renderer bundler engine", () => {
  it("resolves `vite` to the Rust-engine (rolldown-vite) distribution", () => {
    expect(installedVite().name).toBe("rolldown-vite");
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
    ["/x/node_modules/react/index.js", "react-vendor"],
    ["/x/node_modules/scheduler/index.js", "react-vendor"],
    ["/x/node_modules/@codemirror/view/dist/index.js", "codemirror-vendor"],
    ["/x/node_modules/@lezer/common/dist/index.js", "codemirror-vendor"],
    ["/x/node_modules/@lezer/markdown/dist/index.js", "editor-controller"],
    ["/x/node_modules/@codemirror/lang-markdown/dist/index.js", "editor-controller"],
    // The other language wrappers stay lazy — pulling all of them into
    // editor-controller grew that bucket by ~650 kB in the Rolldown trial.
    ["/x/node_modules/@codemirror/lang-python/dist/index.js", undefined],
    ["/x/node_modules/@tabler/icons-react/dist/index.js", "icons"],
    ["/x/node_modules/@xyflow/react/dist/index.js", "xyflow-vendor"],
    ["/x/node_modules/d3-scale/dist/d3-scale.js", "xyflow-vendor"],
    [
      "/x/node_modules/@excalidraw/mermaid-to-excalidraw/dist/index.js",
      "mermaid-vendor",
    ],
    ["/x/node_modules/mermaid/dist/mermaid.js", "mermaid-vendor"],
    ["/x/node_modules/@excalidraw/excalidraw/index.js", "excalidraw-vendor"],
    ["/x/node_modules/@radix-ui/react-dialog/dist/index.js", "ui-vendor"],
    ["/x/node_modules/tabbable/dist/index.esm.js", "ui-vendor"],
    ["/x/node_modules/dompurify/dist/purify.js", "ui-vendor"],
    ["/x/node_modules/@tanstack/react-router/dist/index.js", "tanstack-vendor"],
    ["/x/node_modules/tiny-invariant/dist/tiny-invariant.js", "tanstack-vendor"],
    ["/x/packages/graph/src/renderer/sim.ts", "index"],
    ["/x/features/tags/components/TagsView.tsx", "Tags"],
    ["/x/features/bases/components/BasesView.tsx", "index"],
    ["/vault/Basalt/apps/desktop/src/renderer/main.tsx", undefined],
  ];

  it.each(cases)("maps %s to %s", (id, expected) => {
    expect(manualChunks(id)).toBe(expected);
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
  "ui-vendor",
  "tanstack-vendor",
];

describe.skipIf(!existsSync(`${rendererDist}/index.html`))(
  "emitted renderer boundaries (needs a renderer build)",
  () => {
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
  },
);
