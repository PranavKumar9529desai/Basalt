# 10 — `widget://` scheme and sandboxed embed contract

**Type:** task
**Status:** open
**Blocked by:** 16

## Question

What exact scheme privileges, id mapping, response headers, and navigation guards
implement the sandbox the probe measured — without introducing a file-read primitive?

## Context

Measured on Electron 45.2.1 / Chromium 156: `srcdoc` inherits the parent CSP and
cannot be relaxed; real-URL custom schemes do not; `sandbox="allow-scripts"` gives
an opaque origin with no storage and no parent DOM; `frame-ancestors` is enforced.
The existing `asset://` handler (`protocol.ts:26-50`) decodes the pathname, joins it
to the vault root, serves absolute paths verbatim and sets `bypassCSP` — it is not a
model to copy.

## Design (normative)

1. **Opaque ids only.** The host validates a vault-relative `.html` path
   (`canonicalize`, `starts_with(canonical vault root)`, `symlink_metadata` is not a
   symlink, extension is `html`), mints a random id, stores `id -> canonical path` in
   an in-memory map, and `widget://<id>/index.html` looks up that map. Unknown id or
   any path other than `/index.html` is a 404. The request path never reaches the
   filesystem.
2. **Privileges:** `standard: true, secure: true, corsEnabled: false` and nothing
   else. Never `bypassCSP`, `supportFetchAPI`, `allowServiceWorkers`, or `stream`
   unless a later ticket proves it needed and safe.
3. **Response CSP:** `default-src 'none'; script-src 'unsafe-inline'; style-src
   'unsafe-inline'; img-src data: blob:; media-src 'none'; connect-src 'none';
   frame-src 'none'; child-src 'none'; worker-src 'none'; object-src 'none';
   form-action 'none'; base-uri 'none'; frame-ancestors <app ancestor>` (ancestor
   per ticket 16).
4. **Navigation guard:** `webContents.on('will-frame-navigate')` and
   `will-redirect` allow only `widget://<minted-id>/...`; `http(s)` goes to
   `shell.openExternal`; everything else is cancelled. A frame may always navigate
   itself, so without this the "no network egress" claim is false.
5. **Caps and hygiene:** widget file cap (5 MB at ingest, 404 beyond); no response
   header derived from user bytes (static MIME only, no `Content-Disposition` from
   the asset name); serve through the streaming/net path rather than a whole-file
   buffer; widgets never auto-mount.

## Done when

- `apps/desktop/src/main/widgetScheme.ts` implements 1-5, with tests for:
  traversal (`%2e%2e`, absolute `/etc/passwd`), symlinked asset, unknown id,
  oversized file, and a widget that sets `location='https://example.com'`
  (navigation cancelled, frame stays on `widget://`).
- Parent `frame-src` naming is verified in the packaged build, not a harness.
- The OOPIF question is answered by measurement (does `widget://` get its own
  renderer process) and the result is recorded; if not isolated, the accepted
  availability risk is written down.
