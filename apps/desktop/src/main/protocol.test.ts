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

vi.mock("electron", () => ({
  protocol: {
    registerSchemesAsPrivileged: vi.fn(),
    handle: (scheme: string, handler: (request: { url: string }) => Promise<Response>) => {
      handlers.set(scheme, handler);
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

import { setupAssetProtocol } from "./protocol";

let vault = "";
let outside = "";

beforeAll(async () => {
  vault = await fs.promises.mkdtemp(path.join(os.tmpdir(), "basalt-asset-vault-"));
  outside = await fs.promises.mkdtemp(path.join(os.tmpdir(), "basalt-asset-outside-"));
  await fs.promises.writeFile(path.join(vault, "note.png"), "png-bytes");
  await fs.promises.writeFile(path.join(vault, "widget.html"), "<script>x()</script>");
  await fs.promises.writeFile(path.join(vault, "chart.svg"), "<svg/>");
  await fs.promises.writeFile(path.join(outside, "secret.txt"), "SECRET");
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
