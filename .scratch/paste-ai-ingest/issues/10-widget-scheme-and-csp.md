# 10 — `widget://` scheme and sandboxed embed contract

**Type:** task
**Status:** resolved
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
  and oversized file.
- Parent `frame-src` naming is verified in the packaged build, not a harness.
- The OOPIF question is answered by measurement (does `widget://` get its own
  renderer process) and the result is recorded; if not isolated, the accepted
  availability risk is written down.

## Answer

`apps/desktop/src/main/widgetScheme.ts`: `mintWidget` validates a vault-relative
`.html` (extension, NUL, absolute/drive path, `..` segment, `lstat` symlink,
canonical-prefix escape, 5 MiB cap) and returns a random id; the handler serves only
`/index.html` for a known id, re-checks the file at serve time, and streams it with
constant MIME + CSP. `guardWidgetNavigation` cancels every subframe navigation that is
not a minted widget id and hands `http(s)` to the system browser.

**Two gaps closed during merge:** the id map is bounded (256, oldest evicted) instead
of growing for the process lifetime; and an id stops serving once its vault is no
longer the active one, so a widget minted in vault A cannot render after switching to
vault B.

15 vitest cases, tsc clean, oxlint clean. Commit `33e53418`.

**Navigation measured in a live frame (Electron 45.2.1, Linux X11), not a mocked
event:** `location='widget://<unknown-id>/index.html'` fires `will-frame-navigate`,
the guard cancels it, and the frame stays on its minted URL. `location =
'https://example.com'` never reaches the guard: the renderer CSP (`frame-src`)
blocks it with `ERR_BLOCKED_BY_CSP` before the browser process is consulted, so no
request leaves, but the frame lands on the blocked URL rather than staying on the
widget. A widget can blank its own leaf; it cannot egress or touch the editor. The
mock-based claim "navigation cancelled, frame stays on `widget://`" was only true
for the widget-scheme half.

**OOPIF measured (Electron 45.2.1, Linux X11):** with the shipped scheme
privileges, the widget CSP and `sandbox="allow-scripts"`, the frame gets its own
renderer process — `WebFrameMain.processId` 5 / distinct OS pid vs the top frame's
4. A widget cannot block the editor process in that configuration, so the
`WebContentsView` fallback is not needed for availability. Windows, macOS and the
packaged asar build remain unmeasured.
