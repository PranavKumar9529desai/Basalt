import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ViteDevServer } from "vite";
import { bundleExcalidrawFonts } from "./plugins";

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
