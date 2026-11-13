import { protocol, net } from 'electron';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { prodCsp } from './csp';

/** Origin the packaged renderer is served from: `app://app/index.html`. */
export const APP_ORIGIN = 'app://app';
export const APP_INDEX_URL = `${APP_ORIGIN}/index.html`;
const APP_HOST = 'app';

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

export function registerPrivilegedSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    {
      // The renderer's origin. `standard` + `secure` give it a real origin
      // (`app://app`) with response headers, which `file://` cannot have —
      // that is what makes the CSP enforceable at all.
      scheme: 'app',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: false,
      },
    },
    {
      scheme: 'asset',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        // The renderer fetches `asset://` for image copy/paste and drawing
        // import. `supportFetchAPI` alone only allows same-origin calls;
        // without `corsEnabled` Chromium rejects the request outright
        // ("Cross origin requests are only supported for protocol schemes").
        corsEnabled: true,
        stream: true,
        // No `bypassCSP`: with the renderer's CSP in effect, `asset:` is
        // enumerated in `img-src`/`media-src`/`frame-src` instead. Bypassing
        // would make those directives decorative for vault media.
      },
    },
    {
      // Sandboxed widget documents (issue 10). `standard` + `secure` give each
      // widget a real origin and response headers, which is what makes its own
      // CSP enforceable. Nothing else: no `supportFetchAPI` (a widget must not
      // fetch), no `corsEnabled`, no `bypassCSP`, no service workers, no
      // stream. The handler in `widgetScheme.ts` serves from an id -> path map,
      // so the request URL never reaches the filesystem.
      scheme: 'widget',
      privileges: {
        standard: true,
        secure: true,
        corsEnabled: false,
      },
    },
  ]);
}

/** sha256 (base64) of every inline `<script>` so `script-src` can name them. */
function inlineScriptHashes(html: string): string[] {
  return [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(
    ([, body]) => createHash('sha256').update(body ?? '').digest('base64'),
  );
}

/**
 * `fs.realpath` with a literal fallback: inside an asar archive `realpath` can
 * be unavailable, and a missing file must still surface as a 404 from the read
 * rather than as a 403 from a failed canonicalization.
 */
async function canonicalPath(target: string): Promise<string> {
  try {
    return await fs.promises.realpath(target);
  } catch {
    return target;
  }
}

function notFound(requestUrl: string, reason: string, status = 404): Response {
  console.error(`[Protocol:app] ${reason}: ${requestUrl}`);
  return new Response(status === 403 ? 'Forbidden' : 'Not found', { status });
}

export function setupAppProtocol(rendererRoot: string): void {
  const root = path.resolve(rendererRoot);
  // Canonical root: the only directory this protocol is allowed to read, so a
  // symlinked asset inside the build cannot pull the policy's blind spot over
  // an arbitrary file. Resolved once per process.
  let canonicalRoot: Promise<string> | null = null;
  const rootRealPath = () =>
    (canonicalRoot ??= canonicalPath(root).then((real) => {
      if (real === root && !fs.existsSync(root)) {
        console.error(`[Protocol:app] renderer root missing: ${root}`);
      }
      return real;
    }));

  protocol.handle('app', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname !== APP_HOST) return notFound(request.url, 'unknown host');

      const rootReal = await rootRealPath();
      // Drop exactly the URL's own leading slash — not every slash: a decoded
      // `//etc/passwd` must stay absolute so it is rejected, not re-rooted.
      let relative = decodeURIComponent(url.pathname);
      if (relative.startsWith('/')) relative = relative.slice(1);
      if (
        relative.includes('\0') ||
        path.isAbsolute(relative) ||
        /^[a-zA-Z]:/.test(relative) ||
        relative.split(/[\\/]/).includes('..')
      ) {
        return notFound(request.url, 'path escapes renderer root', 403);
      }
      // Extension-less paths are SPA routes → the entry document. Anything with
      // an extension must be a real file: a typo'd asset should 404 loudly
      // rather than silently return HTML.
      const target = path.extname(relative) === '' ? 'index.html' : relative;
      const filePath = await canonicalPath(path.resolve(rootReal, target));
      // Canonical prefix check: resolves symlinks inside the build, so a link
      // cannot pull a file from outside the renderer root into the app origin.
      if (filePath !== rootReal && !filePath.startsWith(rootReal + path.sep)) {
        return notFound(request.url, 'path escapes renderer root', 403);
      }

      const body = await fs.promises.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const isHtml = ext === '.html';
      const headers: Record<string, string> = {
        'Content-Type': MIME_BY_EXT[ext] ?? 'application/octet-stream',
        'Content-Security-Policy': prodCsp(isHtml ? inlineScriptHashes(body.toString('utf8')) : []),
      };
      return new Response(body, { headers });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'EISDIR') return notFound(request.url, 'not found');
      console.error('[Protocol:app] Failed to serve', request.url, err);
      return notFound(request.url, 'serve failure');
    }
  });
}

export function setupAssetProtocol(getVaultRoot: () => string | null): void {
  protocol.handle('asset', (request) => {
    try {
      // `asset://localhost/<path>` — `localhost` is the required authority
      // sentinel for a standard scheme, not a host; the path is the file.
      const url = new URL(request.url);
      let filePath = decodeURIComponent(url.pathname);

      // Strip leading slash on Windows drive letters: /C:/path -> C:/path
      if (process.platform === 'win32' && /^\/[a-zA-Z]:/.test(filePath)) {
        filePath = filePath.slice(1);
      }

      // If relative, resolve against vault root
      if (!path.isAbsolute(filePath)) {
        const root = getVaultRoot();
        if (root) {
          filePath = path.join(root, filePath);
        }
      }

      const absoluteNormalized = path.resolve(filePath);
      // pathToFileURL encodes spaces/`#`/`?`; interpolating into `file://`
      // leaves them raw and net.fetch rejects or truncates the path.
      return net.fetch(pathToFileURL(absoluteNormalized).toString());
    } catch (err) {
      console.error('[Protocol:asset] Failed to serve asset:', request.url, err);
      return new Response('Asset not found', { status: 404 });
    }
  });
}
