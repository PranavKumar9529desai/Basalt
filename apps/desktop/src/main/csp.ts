import type { Session } from 'electron';

/**
 * Production renderer policy, delivered as a response header by the `app://`
 * handler (see `protocol.ts`). A `file://` page cannot carry response headers,
 * which is why the renderer is served from `app://app` (issue 16 decision).
 *
 * Directive rationale:
 * - `default-src 'none'` — deny by default; every allowed source is enumerated.
 * - `script-src 'self'` — the bundle is the only script source. The boot seed
 *   `<script>` in `index.html` is inline, so the handler appends its sha256 to
 *   this directive instead of widening it to `'unsafe-inline'`.
 * - `style-src 'self' 'unsafe-inline'` — CM6/mermaid/KaTeX inject `<style>`
 *   at runtime; a nonce would have to be threaded through every package.
 * - `img-src 'self' asset: data: blob:` — vault media over `asset://`, plus
 *   data/blob URLs for pasted/drawn images.
 * - `media-src asset: blob:` — video/audio embeds come from the vault only.
 * - `font-src 'self' data:` — bundled fonts and inline data-URI faces.
 * - `connect-src 'self'` — RPC goes through the contextBridge, not the network.
 * - `frame-src 'self' asset:` — plugin iframe leaves (ADR-050) and the PDF
 *   asset leaf. Ticket 10 appends `widget:` here for the WASM widget lane.
 * - `worker-src`/`child-src 'self' blob:` — the WASM/graph workers are bundled
 *   modules plus blob workers.
 * - `object-src 'none'`, `base-uri 'none'`, `form-action 'none'` — the app
 *   embeds no plugins, rewrites no base URL, and submits no forms.
 * - `frame-ancestors 'none'` — nothing may frame the app.
 */
const PROD_DIRECTIVES = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' asset: data: blob:",
  "media-src asset: blob:",
  "font-src 'self' data:",
  // `asset:` is required by the editor's "Copy image" path, which fetches the
  // rendered media bytes before writing them to the clipboard
  // (`features/editor/components/ContextMenu.tsx`). Moving that read behind the
  // host bridge would let this revert to `'self'`.
  "connect-src 'self' asset:",
  "frame-src 'self' asset:",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
];

/**
 * The production policy, with `inlineScriptHashes` (base64 sha256 digests of
 * each inline `<script>` served in the document) allowlisted on `script-src`.
 */
export function prodCsp(inlineScriptHashes: readonly string[] = []): string {
  const hashes = inlineScriptHashes.map((hash) => ` 'sha256-${hash}'`).join('');
  return PROD_DIRECTIVES.map((directive) =>
    directive === "script-src 'self'" ? `script-src 'self'${hashes}` : directive,
  ).join('; ');
}

/**
 * Dev-only policy for the Vite server origin. Same shape as production plus
 * what HMR needs: `'unsafe-inline'` for Vite's injected client preamble and
 * `ws:`/`http(s):` for the HMR socket and module fetches. NEVER applied to
 * `app://` — `applyDevCsp` only rewrites the dev origin's responses.
 */
const DEV_CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' asset: data: blob: https:",
  "media-src asset: blob:",
  "font-src 'self' data:",
  "connect-src 'self' asset: ws: http: https:",
  "frame-src 'self' asset:",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Dev server URL, shared by the loader and the navigation policy. */
export function devServerUrl(): string {
  return process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:1425';
}

/**
 * Attach the relaxed policy to the Vite origin only. Scoped by URL so the
 * `app://` responses keep the strict production header.
 */
export function applyDevCsp(target: Session, devUrl: string): void {
  const devOrigin = new URL(devUrl).origin;
  target.webRequest.onHeadersReceived((details, callback) => {
    if (!details.url.startsWith(devOrigin)) {
      callback({});
      return;
    }
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [DEV_CSP],
      },
    });
  });
}
