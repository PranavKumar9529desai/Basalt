import { createRequire } from "node:module";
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
    ["/x/vite/preload-helper", "vite-preload"],
    ["/x/features/editor/lib/controller/controller.ts", "editor-controller"],
    ["/x/packages/ui/src/index.ts", "app-shared"],
    ["/x/node_modules/zustand/esm/index.mjs", "app-shared"],
    ["/x/node_modules/react/index.js", "react-vendor"],
    ["/x/node_modules/scheduler/index.js", "react-vendor"],
    ["/x/node_modules/@codemirror/view/dist/index.js", "codemirror-vendor"],
    ["/x/node_modules/@lezer/common/dist/index.js", "codemirror-vendor"],
    ["/x/node_modules/@codemirror/lang-markdown/dist/index.js", undefined],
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
    ["/x/node_modules/dompurify/dist/purify.js", "ui-vendor"],
    ["/x/node_modules/@tanstack/react-router/dist/index.js", "tanstack-vendor"],
    ["/vault/Basalt/apps/desktop/src/renderer/main.tsx", undefined],
  ];

  it.each(cases)("maps %s to %s", (id, expected) => {
    expect(manualChunks(id)).toBe(expected);
  });
});
