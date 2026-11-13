import { net, protocol, shell } from 'electron';
import type { Event as ElectronEvent, WebContents } from 'electron';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { widgetCsp } from './csp';

/**
 * `widget://` — the embed lane for vault widgets (issue 10).
 *
 * Two properties make this scheme safe to point an iframe at:
 *
 * 1. **The URL is not a path.** `mintWidget` validates a vault-relative `.html`
 *    file once, then hands out a random id. `widget://<id>/index.html` looks
 *    that id up in this module's map, so traversal, absolute paths, UNC hosts
 *    and symlinks are not "sanitized" at request time — they simply cannot be
 *    expressed. Unknown id or any path other than `/index.html` is a 404.
 * 2. **The response describes itself, never the file.** MIME is a constant and
 *    the CSP is a constant, so no vault byte can shape a header.
 */
export const WIDGET_SCHEME = 'widget';
/** Mint-time and serve-time cap. Beyond it the file is not a widget. */
export const MAX_WIDGET_BYTES = 5 * 1024 * 1024;
const ENTRY_PATH = '/index.html';

/** One minted widget: the validated path and the vault it was minted from. */
interface WidgetEntry {
  path: string;
  vaultRoot: string;
}

/**
 * id -> entry. Written only by `mintWidget`.
 *
 * Bounded: an unbounded map is a slow leak in a long session, and evicting the
 * oldest id is safe because a card re-mints when it is opened again.
 */
const widgets = new Map<string, WidgetEntry>();
const MAX_WIDGETS = 256;

/** The only URL a minted id is ever served at. */
export function widgetUrl(id: string): string {
  return `${WIDGET_SCHEME}://${id}${ENTRY_PATH}`;
}

/**
 * Validate `relativePath` against the vault root and return the opaque id that
 * names it. Throws with a reason; callers treat any throw as "not a widget" and
 * fall back to the static embed, so a rejected file is never a hard failure.
 */
export async function mintWidget(vaultRoot: string, relativePath: string): Promise<string> {
  if (
    !relativePath.endsWith('.html') ||
    relativePath.includes('\0') ||
    path.isAbsolute(relativePath) ||
    /^[a-zA-Z]:/.test(relativePath) ||
    relativePath.split(/[\\/]/).includes('..')
  ) {
    throw new Error(`widget path is not a vault-relative .html file: ${relativePath}`);
  }

  const root = await fs.promises.realpath(vaultRoot);
  const target = path.resolve(root, relativePath);

  // `lstat`, not `stat`: a symlink is rejected even when it resolves inside the
  // vault, so a widget can never be a pointer whose target changes under us.
  const stats = await fs.promises.lstat(target);
  if (stats.isSymbolicLink()) throw new Error(`widget asset is a symlink: ${relativePath}`);
  if (!stats.isFile()) throw new Error(`widget asset is not a file: ${relativePath}`);
  if (stats.size > MAX_WIDGET_BYTES) {
    throw new Error(`widget asset exceeds ${MAX_WIDGET_BYTES} bytes: ${relativePath}`);
  }

  // Canonical prefix check: a parent directory inside the vault that is itself a
  // symlink still resolves out of the vault, and `lstat` on the leaf would not
  // see it.
  const canonical = await fs.promises.realpath(target);
  if (!canonical.startsWith(root + path.sep)) {
    throw new Error(`widget asset escapes the vault: ${relativePath}`);
  }

  const id = randomBytes(16).toString('hex');
  if (widgets.size >= MAX_WIDGETS) {
    const oldest = widgets.keys().next().value;
    if (oldest !== undefined) widgets.delete(oldest);
  }
  widgets.set(id, { path: canonical, vaultRoot: root });
  return id;
}

function notFound(requestUrl: string, reason: string): Response {
  console.error(`[Protocol:widget] ${reason}: ${requestUrl}`);
  return new Response('Not found', { status: 404 });
}

/**
 * Serve minted widgets. `ancestors` is the allowed embedder list for
 * `frame-ancestors` (`app:` in production, plus the Vite origin in dev).
 */
export function setupWidgetProtocol(
  ancestors: readonly string[],
  getActiveVaultRoot?: () => string | null,
): void {
  const csp = widgetCsp(ancestors);

  protocol.handle(WIDGET_SCHEME, async (request) => {
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return notFound(request.url, 'unparseable url');
    }

    // Anything but `widget://<id>/index.html` is not a thing this handler
    // serves. The check is on the parsed URL, before any filesystem access —
    // `%2e%2e`, `//`, `/etc/passwd` and `widget://other-host/...` all die here.
    if (url.pathname !== ENTRY_PATH || url.port !== '') {
      return notFound(request.url, 'path is not /index.html');
    }

    const entry = widgets.get(url.hostname);
    if (!entry) return notFound(request.url, 'unknown widget id');
    const target = entry.path;

    try {
      // A widget minted in vault A must not stay servable after the user opens
      // vault B: the id is process-lifetime, the vault is not.
      if (getActiveVaultRoot) {
        const active = getActiveVaultRoot();
        const activeRoot = active ? await fs.promises.realpath(active).catch(() => null) : null;
        if (activeRoot === null) return notFound(request.url, 'no active vault');
        if (activeRoot !== entry.vaultRoot) {
          return notFound(request.url, 'widget belongs to a different vault');
        }
      }

      // Re-check at serve time: the map holds a canonical path, but the file
      // behind it can be replaced after minting.
      const stats = await fs.promises.lstat(target);
      if (!stats.isFile()) return notFound(request.url, 'widget is no longer a regular file');
      if (stats.size > MAX_WIDGET_BYTES) return notFound(request.url, 'widget grew past the cap');

      // Re-confine at serve time: a parent directory inside the vault can be
      // replaced by a symlink after minting, and `lstat` only sees the leaf.
      const canonical = await fs.promises.realpath(target).catch(() => null);
      if (!canonical || !canonical.startsWith(entry.vaultRoot + path.sep)) {
        return notFound(request.url, 'widget escaped the vault');
      }

      // Stream rather than buffer: `net.fetch` is the same path the `asset://`
      // handler uses for file URLs, and a widget is up to 5 MiB of user bytes.
      const upstream = await net.fetch(pathToFileURL(canonical).toString());
      if (!upstream.ok || !upstream.body) return notFound(request.url, 'widget read failed');

      return new Response(upstream.body, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': csp,
        },
      });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return notFound(request.url, 'widget vanished');
      console.error('[Protocol:widget] Failed to serve', request.url, err);
      return notFound(request.url, 'serve failure');
    }
  });
}

type NavEvent = ElectronEvent<{ url: string; isMainFrame: boolean }>;

/**
 * Cancel every subframe navigation that is not a minted widget URL. A sandboxed
 * frame is still allowed to navigate *itself*, so without this hook
 * `connect-src 'none'` would only stop scripted requests, not `location = ...`
 * — the "no network egress" claim would be false.
 *
 * The top-level document is left alone: `window.ts` owns that policy.
 * `http(s)` opens in the system browser, matching the rest of the app.
 */
export function guardWidgetNavigation(contents: WebContents): void {
  const guard = (event: NavEvent): void => {
    if (event.isMainFrame) return;

    let target: URL;
    try {
      target = new URL(event.url);
    } catch {
      event.preventDefault();
      return;
    }

    if (target.protocol === `${WIDGET_SCHEME}:`) {
      // Only the one URL a mint can produce is a legitimate frame location;
      // any other path on a known id is a navigation away from the widget.
      if (target.pathname === ENTRY_PATH && target.port === '' && widgets.has(target.hostname)) {
        return;
      }
      event.preventDefault();
      return;
    }

    event.preventDefault();
    if (target.protocol === 'http:' || target.protocol === 'https:') {
      void shell.openExternal(event.url);
    }
  };

  contents.on('will-frame-navigate', guard);
  contents.on('will-redirect', guard);
}
