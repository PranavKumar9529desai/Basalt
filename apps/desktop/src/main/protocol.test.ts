import { describe, expect, it, vi, beforeAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * The `asset://` handler is reachable from any script on the app origin, so its
 * containment rules are the security boundary under test: only files inside the
 * active vault, never markup, always `nosniff`.
 *
 * `electron` is mocked at the two seams the handler uses — the protocol
 * registry and `net.fetch` — with `net.fetch` doing real file I/O, exactly what
 * it does for `file://` in the real process.
 */
const handlers = new Map<string, (request: { url: string }) => Promise<Response>>();
const sources = new Map<string, { routes: Array<{ match?: { host?: string; path?: string }; source: { type: string; root: string; index?: string; headers?: Record<string, string> } }> }>();
const { registerSchemesMock } = vi.hoisted(() => ({
  registerSchemesMock: vi.fn(),
}));

vi.mock("electron", () => ({
  protocol: {
    registerSchemesAsPrivileged: registerSchemesMock,
    handle: (scheme: string, handler: (request: { url: string }) => Promise<Response>) => {
      handlers.set(scheme, handler);
    },
    registerSource: (scheme: string, source: { routes: Array<{ match?: { host?: string; path?: string }; source: { type: string; root: string; index?: string; headers?: Record<string, string> } }> }) => {
      sources.set(scheme, source);
    },
  },
  net: {
    fetch: async (url: string) => {
      const body = await fs.promises.readFile(new URL(url));
      return new Response(body, {
        headers: { "content-type": "application/octet-stream" },
      });
    },
  },
}));

import { registerPrivilegedSchemes, setupAppProtocol, setupAssetProtocol } from "./protocol";

let vault = "";
let outside = "";
let rendererRoot = "";

beforeAll(async () => {
  vault = await fs.promises.mkdtemp(path.join(os.tmpdir(), "basalt-asset-vault-"));
  outside = await fs.promises.mkdtemp(path.join(os.tmpdir(), "basalt-asset-outside-"));
  rendererRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), "basalt-app-renderer-"));
  await fs.promises.mkdir(path.join(rendererRoot, "assets"), { recursive: true });
  await fs.promises.writeFile(path.join(rendererRoot, "index.html"), "<html><head><script>window.__boot=1;</script></head><body>ok</body></html>");
  await fs.promises.writeFile(path.join(rendererRoot, "assets", "index-AbCdEf12.js"), "console.log(1);");
  await fs.promises.writeFile(path.join(rendererRoot, "assets", "index-AbCdEf12.css"), "body{}");
  await fs.promises.writeFile(path.join(vault, "note.png"), "png-bytes");
  await fs.promises.writeFile(path.join(vault, "widget.html"), "<script>x()</script>");
  await fs.promises.writeFile(path.join(vault, "chart.svg"), "<svg/>");
  await fs.promises.writeFile(path.join(outside, "secret.txt"), "SECRET");
  setupAppProtocol(rendererRoot);
  setupAssetProtocol(() => vault);
});

function serve(url: string) {
  const handler = handlers.get("asset");
  if (!handler) throw new Error("asset protocol was not registered");
  return handler({ url });
}

describe("asset:// containment", () => {
  it("serves a file inside the vault", async () => {
    const res = await serve(`asset://localhost${vault}/note.png`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("png-bytes");
  });

  it("treats a leading-slash path as absolute, not vault-relative", async () => {
    // `asset://` URLs always carry a leading `/`, so the vault-relative branch
    // only applies to paths without one. This documents the real contract:
    // callers hand the protocol absolute paths (convertFileSrc does).
    const res = await serve("asset://localhost/note.png");
    expect(res.status).toBe(404);
  });

  it("refuses a file outside the vault", async () => {
    const res = await serve(`asset://localhost${outside}/secret.txt`);
    expect(res.status).toBe(403);
    expect(await res.text()).not.toContain("SECRET");
  });

  it("refuses dot-segment escapes", async () => {
    const res = await serve(`asset://localhost${vault}/../${path.basename(outside)}/secret.txt`);
    expect(res.status).toBe(403);
  });

  it("refuses markup, which belongs to widget://", async () => {
    const res = await serve(`asset://localhost${vault}/widget.html`);
    expect(res.status).toBe(403);
  });

  it("serves svg with a policy that cannot run", async () => {
    const res = await serve(`asset://localhost${vault}/chart.svg`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("marks every response nosniff", async () => {
    const res = await serve(`asset://localhost${vault}/note.png`);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("refuses everything when no vault is open", async () => {
    setupAssetProtocol(() => null);
    const res = await serve(`asset://localhost${vault}/note.png`);
    expect(res.status).toBe(404);
    setupAssetProtocol(() => vault);
  });

  it("does not leak bytes for a missing file", async () => {
    const res = await serve(`asset://localhost${vault}/missing.png`);
    expect(res.status).toBe(404);
  });
});

describe("app:// V8 code cache and cache headers", () => {
  it("registers the app scheme with standard and codeCache privileges", () => {
    registerSchemesMock.mockClear();
    registerPrivilegedSchemes();
    expect(registerSchemesMock).toHaveBeenCalledTimes(1);
    const schemes = registerSchemesMock.mock.calls[0]?.[0] as Array<{
      scheme: string;
      privileges: Record<string, unknown>;
    }>;
    const appScheme = schemes.find((entry) => entry.scheme === "app");
    expect(appScheme).toBeDefined();
    expect(appScheme?.privileges.standard).toBe(true);
    expect(appScheme?.privileges.secure).toBe(true);
    expect(appScheme?.privileges.codeCache).toBe(true);
  });

  it("registers declarative app:// routes with immutable /assets/ and no-cache root", () => {
    const appSource = sources.get("app");
    expect(appSource).toBeDefined();
    expect(appSource?.routes).toHaveLength(2);

    const assetsRoute = appSource?.routes[0];
    expect(assetsRoute?.match).toEqual({ host: "app", path: "/assets/" });
    expect(assetsRoute?.source.type).toBe("directory");
    expect(assetsRoute?.source.root).toBe(path.join(rendererRoot, "assets"));
    expect(assetsRoute?.source.index).toBe("");
    expect(assetsRoute?.source.headers?.["Cache-Control"]).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(assetsRoute?.source.headers?.["Timing-Allow-Origin"]).toBe("*");
    expect(assetsRoute?.source.headers?.["Content-Security-Policy"]).toBeDefined();
    expect(assetsRoute?.source.headers?.["Content-Security-Policy"]).not.toContain("'sha256-");

    const rootRoute = appSource?.routes[1];
    expect(rootRoute?.match).toEqual({ host: "app", path: "/" });
    expect(rootRoute?.source.type).toBe("directory");
    expect(rootRoute?.source.root).toBe(rendererRoot);
    expect(rootRoute?.source.index).toBe("index.html");
    expect(rootRoute?.source.headers?.["Cache-Control"]).toBe("no-cache");
    expect(rootRoute?.source.headers?.["Timing-Allow-Origin"]).toBe("*");
    expect(rootRoute?.source.headers?.["Content-Security-Policy"]).toContain("'sha256-");
  });
});
