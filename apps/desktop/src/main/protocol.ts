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
        codeCache: true,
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

export function setupAppProtocol(rendererRoot: string): void {
  const root = path.resolve(rendererRoot);
  if (!fs.existsSync(root)) {
    console.error(`[Protocol:app] renderer root missing: ${root}`);
  }
  const staticAssetCsp = prodCsp([]);
  let indexCsp = staticAssetCsp;
  try {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    indexCsp = prodCsp(inlineScriptHashes(html));
  } catch (err) {
    console.error(`[Protocol:app] failed to read index.html for CSP: ${root}`, err);
  }

  protocol.registerSource('app', {
    routes: [
      {
        match: { host: APP_HOST, path: '/assets/' },
        source: {
          type: 'directory',
          root: path.join(root, 'assets'),
          index: '',
          headers: {
            'Content-Security-Policy': staticAssetCsp,
            'Timing-Allow-Origin': '*',
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        },
      },
      {
        match: { host: APP_HOST, path: '/' },
        source: {
          type: 'directory',
          root,
          index: 'index.html',
          headers: {
            'Content-Security-Policy': indexCsp,
            'Timing-Allow-Origin': '*',
            'Cache-Control': 'no-cache',
          },
        },
      },
    ],
  });
}

export function setupAssetProtocol(getVaultRoot: () => string | null): void {
  // Markup is never served from this origin: an html asset is a widget, and a
  // widget is only ever served over `widget://` with its own response CSP.
  const MARKUP_EXTENSIONS = new Set(['.html', '.htm', '.xhtml']);
  // An SVG is fine as an image (`<img>` ignores its script), but it is also a
  // document if something frames it. Serve it with a policy that cannot run.
  const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'";

  const deny = (requestUrl: string, reason: string, status = 404): Response => {
    console.error(`[Protocol:asset] ${reason}: ${requestUrl}`);
    return new Response(status === 403 ? 'Forbidden' : 'Asset not found', { status });
  };

  protocol.handle('asset', async (request) => {
    try {
      // `asset://localhost/<path>` — `localhost` is the required authority
      // sentinel for a standard scheme, not a host; the path is the file.
      const url = new URL(request.url);
      let filePath = decodeURIComponent(url.pathname);

      // Strip leading slash on Windows drive letters: /C:/path -> C:/path
      if (process.platform === 'win32' && /^\/[a-zA-Z]:/.test(filePath)) {
        filePath = filePath.slice(1);
      }

      const root = getVaultRoot();
      if (!root) return deny(request.url, 'no active vault');

      // If relative, resolve against vault root
      if (!path.isAbsolute(filePath)) {
        filePath = path.join(root, filePath);
      }

      // Any script on the app origin can call this scheme, so it may only serve
      // files inside the active vault — the containment check is the handler's
      // job, not the caller's.
      const canonicalRoot = await fs.promises.realpath(root).catch(() => null);
      const canonicalFile = await fs.promises
        .realpath(path.resolve(filePath))
        .catch(() => null);
      if (!canonicalRoot || !canonicalFile) return deny(request.url, 'unresolvable path');
      if (
        canonicalFile !== canonicalRoot &&
        !canonicalFile.startsWith(canonicalRoot + path.sep)
      ) {
        return deny(request.url, 'path escapes the vault', 403);
      }

      const ext = path.extname(canonicalFile).toLowerCase();
      if (MARKUP_EXTENSIONS.has(ext)) {
        return deny(request.url, 'markup is served over widget://, not asset://', 403);
      }

      // pathToFileURL encodes spaces/`#`/`?`; interpolating into `file://`
      // leaves them raw and net.fetch rejects or truncates the path.
      const upstream = await net.fetch(pathToFileURL(canonicalFile).toString());
      const headers = new Headers(upstream.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      if (ext === '.svg') headers.set('Content-Security-Policy', SVG_CSP);
      return new Response(upstream.body, { status: upstream.status, headers });
    } catch (err) {
      console.error('[Protocol:asset] Failed to serve asset:', request.url, err);
      return new Response('Asset not found', { status: 404 });
    }
  });
}
