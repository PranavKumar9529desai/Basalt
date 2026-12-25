import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ViteDevServer } from "vite";
import { bundleExcalidrawFonts, formatEagerEntryViolations } from "./plugins";

type Middleware = (
  req: { url?: string },
  res: {
    setHeader: (name: string, value: string) => void;
    end: (body: Uint8Array) => void;
  },
  next: () => void,
) => void;

interface Probe {
  next: boolean;
  headers: Record<string, string>;
  bytes: number;
}

const fontsDir = path.join(
  path.dirname(createRequire(import.meta.url).resolve("@excalidraw/excalidraw")),
  "fonts",
);
const sampleFont = fs.readdirSync(path.join(fontsDir, "Excalifont"))[0];

function middleware(): Middleware {
  const plugin = bundleExcalidrawFonts();
  const hook = plugin.configureServer;
  if (typeof hook !== "function") throw new Error("configureServer is not a function");
  let installed: Middleware | undefined;
  const configure = hook as (server: ViteDevServer) => void;
  configure({
    middlewares: {
      use: (_mount: string, handler: Middleware) => {
        installed = handler;
      },
    },
  } as unknown as ViteDevServer);
  if (!installed) throw new Error("middleware was not installed");
  return installed;
}

function request(url: string, handler: Middleware): Promise<Probe> {
  const { promise, resolve } = Promise.withResolvers<Probe>();
  const headers: Record<string, string> = {};
  handler(
    { url },
    {
      setHeader: (name, value) => {
        headers[name.toLowerCase()] = value;
      },
      end: (body) => resolve({ next: false, headers, bytes: body.byteLength }),
    },
    () => resolve({ next: true, headers, bytes: 0 }),
  );
  return promise;
}

describe("bundleExcalidrawFonts middleware", () => {
  const handler = middleware();

  it("serves a packaged font as font/woff2", async () => {
    const result = await request(`/Excalifont/${sampleFont}`, handler);
    expect(result.next).toBe(false);
    expect(result.headers["content-type"]).toBe("font/woff2");
    expect(result.bytes).toBeGreaterThan(0);
  });

  it("falls through for a traversal path that keeps the woff2 extension", async () => {
    const result = await request("/%2e%2e/%2e%2e/package.woff2", handler);
    expect(result.next).toBe(true);
  });

  it("falls through for a non-font file outside the mount", async () => {
    const result = await request("/%2e%2e/package.json", handler);
    expect(result.next).toBe(true);
  });

  it("falls through for a non-woff2 request", async () => {
    const result = await request("/Excalifont/readme.txt", handler);
    expect(result.next).toBe(true);
  });
});

describe("assertCleanEntryPreload zero-React eager-chunk gate", () => {
  it("passes when React, @ui-sdk/react, and heavy vendors live only in lazy chunks", () => {
    const err = formatEagerEntryViolations({
      "assets/index-11111111.js": {
        type: "chunk",
        fileName: "assets/index-11111111.js",
        isEntry: true,
        imports: ["assets/app-shared-22222222.js", "assets/ui-sdk-core-33333333.js"],
        moduleIds: ["/repo/apps/desktop/src/renderer/main.ts"],
      },
      "assets/app-shared-22222222.js": {
        type: "chunk",
        fileName: "assets/app-shared-22222222.js",
        imports: [],
        moduleIds: ["/repo/packages/utils/src/pure.ts"],
      },
      "assets/ui-sdk-core-33333333.js": {
        type: "chunk",
        fileName: "assets/ui-sdk-core-33333333.js",
        imports: [],
        moduleIds: ["/repo/node_modules/@ui-sdk/core/dist/components/button/button.js"],
      },
      "assets/react-vendor-44444444.js": {
        type: "chunk",
        fileName: "assets/react-vendor-44444444.js",
        imports: [],
        moduleIds: ["/repo/node_modules/react/index.js"],
      },
    });
    expect(err).toBeNull();
  });

  it.each([
    ["react", "/repo/node_modules/react/index.js"],
    ["react-dom", "/repo/node_modules/react-dom/client.js"],
    ["scheduler", "/repo/node_modules/scheduler/index.js"],
    ["@ui-sdk/react", "/repo/node_modules/@ui-sdk/react/dist/button.js"],
  ])(
    "fails when %s enters a transitive eager chunk even without a vendor prefix",
    (label, moduleId) => {
      const err = formatEagerEntryViolations({
        "assets/index-11111111.js": {
          type: "chunk",
          fileName: "assets/index-11111111.js",
          isEntry: true,
          imports: ["assets/helper-22222222.js"],
          moduleIds: ["/repo/apps/desktop/src/renderer/main.ts"],
        },
        "assets/helper-22222222.js": {
          type: "chunk",
          fileName: "assets/helper-22222222.js",
          imports: [],
          moduleIds: [moduleId],
        },
      });
      expect(err, label).not.toBeNull();
      expect(err).toContain("[react-module]");
      expect(err).toContain(moduleId);
      expect(err).toContain("assets/index-11111111.js <- assets/helper-22222222.js");
    },
  );

  it("fails when a forbidden React or heavy vendor chunk is transitively reachable", () => {
    const err = formatEagerEntryViolations({
      "assets/index-11111111.js": {
        type: "chunk",
        fileName: "assets/index-11111111.js",
        isEntry: true,
        imports: ["assets/mid-22222222.js"],
        moduleIds: [],
      },
      "assets/mid-22222222.js": {
        type: "chunk",
        fileName: "assets/mid-22222222.js",
        imports: ["assets/react-vendor-33333333.js", "assets/excalidraw-vendor-44444444.js"],
        moduleIds: [],
      },
      "assets/react-vendor-33333333.js": {
        type: "chunk",
        fileName: "assets/react-vendor-33333333.js",
        imports: [],
        moduleIds: [],
      },
      "assets/excalidraw-vendor-44444444.js": {
        type: "chunk",
        fileName: "assets/excalidraw-vendor-44444444.js",
        imports: [],
        moduleIds: [],
      },
    });
    expect(err).not.toBeNull();
    expect(err).toContain("assets/react-vendor-33333333.js");
    expect(err).toContain("assets/excalidraw-vendor-44444444.js");
  });
});
