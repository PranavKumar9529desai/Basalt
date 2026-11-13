import { describe, expect, it, vi, beforeAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";

/**
 * `widgetScheme.ts` imports a live `electron`; the unit tests here only need the
 * two surfaces it uses — the protocol registry and `net.fetch`. The registry
 * mock is a plain map so the tests can call the handler Electron would call, and
 * `net.fetch` is real file I/O, which is what the real one does for `file://`.
 */
const handlers = new Map<string, (request: { url: string }) => Promise<Response>>();
const openExternal = vi.fn();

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
      return new Response(body);
    },
  },
  shell: { openExternal: (...args: unknown[]) => openExternal(...args) },
}));

import {
  MAX_WIDGET_BYTES,
  guardWidgetNavigation,
  mintWidget,
  setupWidgetProtocol,
  widgetUrl,
} from "./widgetScheme";

let vault = "";

beforeAll(async () => {
  vault = await fs.promises.mkdtemp(path.join(os.tmpdir(), "basalt-widget-"));
  setupWidgetProtocol(["app:"]);
});

async function write(relative: string, contents: string): Promise<string> {
  const target = path.join(vault, relative);
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  await fs.promises.writeFile(target, contents);
  return target;
}

function serve(url: string) {
  const handler = handlers.get("widget");
  if (!handler) throw new Error("widget protocol was not registered");
  return handler({ url });
}

describe("mintWidget", () => {
  it("mints an opaque id for a vault-relative .html file", async () => {
    await write("notes/card.html", "<p>hi</p>");
    const id = await mintWidget(vault, "notes/card.html");
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(id).not.toContain("card");
    expect(widgetUrl(id)).toBe(`widget://${id}/index.html`);
  });

  it("rejects traversal, absolute paths and non-html extensions", async () => {
    await write("inside.html", "<p>ok</p>");
    await write("other.css", "p{}");
    await expect(mintWidget(vault, "../inside.html")).rejects.toThrow(/vault-relative/);
    await expect(mintWidget(vault, "notes/../../inside.html")).rejects.toThrow(/vault-relative/);
    await expect(mintWidget(vault, "/etc/passwd")).rejects.toThrow(/vault-relative/);
    await expect(mintWidget(vault, "C:\\Windows\\evil.html")).rejects.toThrow(/vault-relative/);
    await expect(mintWidget(vault, "other.css")).rejects.toThrow(/vault-relative/);
  });

  it("rejects a symlinked widget even when it points inside the vault", async () => {
    const real = await write("real.html", "<p>real</p>");
    const link = path.join(vault, "link.html");
    await fs.promises.rm(link, { force: true });
    await fs.promises.symlink(real, link);
    await expect(mintWidget(vault, "link.html")).rejects.toThrow(/symlink/);
  });

  it("rejects a file that escapes the vault through a symlinked directory", async () => {
    await fs.promises.mkdtemp(path.join(os.tmpdir(), "basalt-outside-")).then(async (outside) => {
      await fs.promises.writeFile(path.join(outside, "secret.html"), "<p>secret</p>");
      const door = path.join(vault, "door");
      await fs.promises.rm(door, { recursive: true, force: true });
      await fs.promises.symlink(outside, door, "dir");
      await expect(mintWidget(vault, "door/secret.html")).rejects.toThrow(/escapes the vault/);
    });
  });

  it("rejects a file above the 5 MiB cap", async () => {
    await write("big.html", "");
    await fs.promises.truncate(path.join(vault, "big.html"), MAX_WIDGET_BYTES + 1);
    await expect(mintWidget(vault, "big.html")).rejects.toThrow(/exceeds/);
  });
});

describe("widget:// serving", () => {
  it("serves /index.html with a static MIME and the widget CSP", async () => {
    await write("serve.html", "<html><body>hello</body></html>");
    const id = await mintWidget(vault, "serve.html");

    const response = await serve(widgetUrl(id));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(response.headers.get("Content-Security-Policy")).toContain("connect-src 'none'");
    expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors app:");
    expect(response.headers.get("Content-Disposition")).toBeNull();
    expect(await response.text()).toBe("<html><body>hello</body></html>");
  });

  it("404s an unknown id", async () => {
    const response = await serve("widget://0123456789abcdef0123456789abcdef/index.html");
    expect(response.status).toBe(404);
  });

  it("404s anything that is not exactly /index.html", async () => {
    await write("paths.html", "<p>x</p>");
    const id = await mintWidget(vault, "paths.html");

    for (const request of [
      `widget://${id}/`,
      `widget://${id}/other.html`,
      `widget://${id}//index.html`,
      `widget://${id}/etc/passwd`,
      `widget://${id}/index.html/../../etc/passwd`,
    ]) {
      expect((await serve(request)).status, request).toBe(404);
    }
  });

  it("cannot be traversed out of: dot segments collapse to the only served path", async () => {
    await write("traverse.html", "<p>traverse</p>");
    const id = await mintWidget(vault, "traverse.html");
    const canonical = await (await serve(widgetUrl(id))).text();

    // The URL parser removes `..` (raw or percent-encoded) before the handler
    // sees it, so these all name the same minted document — there is no path
    // join to exploit, and the id still resolves through the map, not the FS.
    for (const request of [
      `widget://${id}/../index.html`,
      `widget://${id}/%2e%2e/index.html`,
      `widget://${id}/a/../index.html`,
    ]) {
      const response = await serve(request);
      expect(response.status, request).toBe(200);
      expect(await response.text(), request).toBe(canonical);
    }
  });

  it("404s an id smuggled into the host of another host (UNC-style)", async () => {
    await write("unc.html", "<p>x</p>");
    const id = await mintWidget(vault, "unc.html");
    expect((await serve(`widget://evil.example/${id}/index.html`)).status).toBe(404);
    expect((await serve(`widget://${id}:8080/index.html`)).status).toBe(404);
  });

  it("404s a widget whose file was replaced by a symlink after minting", async () => {
    const original = await write("swap.html", "<p>before</p>");
    const id = await mintWidget(vault, "swap.html");
    const outside = path.join(await fs.promises.mkdtemp(path.join(os.tmpdir(), "basalt-swap-")), "s.html");
    await fs.promises.writeFile(outside, "<p>outside</p>");
    await fs.promises.rm(original);
    await fs.promises.symlink(outside, original);
    expect((await serve(widgetUrl(id))).status).toBe(404);
  });
});

class FakeContents extends EventEmitter {
  fire(event: "will-frame-navigate" | "will-redirect", url: string, isMainFrame: boolean) {
    const preventDefault = vi.fn();
    this.emit(event, { url, isMainFrame, preventDefault });
    return preventDefault;
  }
}

describe("navigation guard", () => {
  it("cancels a widget navigating itself to https and hands it to the browser", async () => {
    await write("probe.html", "<p>x</p>");
    const id = await mintWidget(vault, "probe.html");
    const contents = new FakeContents();
    guardWidgetNavigation(contents as never);

    for (const event of ["will-frame-navigate", "will-redirect"] as const) {
      openExternal.mockClear();
      const prevent = contents.fire(event, "https://example.com/", false);
      expect(prevent).toHaveBeenCalled();
      expect(openExternal).toHaveBeenCalledWith("https://example.com/");
    }

    // The minted widget itself is allowed, including same-document-ish paths.
    expect(contents.fire("will-frame-navigate", widgetUrl(id), false)).not.toHaveBeenCalled();
    // Any other scheme dies silently.
    expect(contents.fire("will-frame-navigate", "file:///etc/passwd", false)).toHaveBeenCalled();
    expect(contents.fire("will-frame-navigate", "app://app/index.html", false)).toHaveBeenCalled();
    expect(
      contents.fire("will-frame-navigate", "widget://0123456789abcdef0123456789abcdef/index.html", false),
    ).toHaveBeenCalled();
  });

  it("leaves the top-level document to the window policy", () => {
    const contents = new FakeContents();
    guardWidgetNavigation(contents as never);
    expect(contents.fire("will-frame-navigate", "app://app/index.html", true)).not.toHaveBeenCalled();
  });
});

describe("vault lifetime", () => {
  it("stops serving an id minted in a different vault", async () => {
    await write("other.html", "<p>other</p>");
    const id = await mintWidget(vault, "other.html");

    const otherVault = await fs.promises.mkdtemp(path.join(os.tmpdir(), "basalt-other-"));
    setupWidgetProtocol(["app:"], () => otherVault);

    const res = await serve(widgetUrl(id));
    expect(res.status).toBe(404);
  });

  it("serves while its own vault is the active one", async () => {
    await write("mine.html", "<p>mine</p>");
    const id = await mintWidget(vault, "mine.html");

    setupWidgetProtocol(["app:"], () => vault);

    const res = await serve(widgetUrl(id));
    expect(res.status).toBe(200);
  });
});
