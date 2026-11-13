# ADR-106: HTML Widget Embedding — `app://` Origin, `widget://` Scheme, Sandbox and CSP

**Decision (TL;DR):** The packaged renderer runs on a registered `app://`
standard+secure origin so a CSP can exist and `frame-ancestors` can name a real
ancestor. A vault `.html` file is served only through a `widget://` standard+secure
scheme that maps an opaque, host-minted id to a validated vault path, and is
mounted in an iframe with `sandbox="allow-scripts"` and a response CSP of
`default-src 'none'` with `frame-ancestors app:`. An `html` asset never resolves
to `asset://`; there is no second file-serving path for it.

**Status:** Accepted (2026-11-13); implementation in flight (`app://` origin,
widget scheme, asset-leaf branch)
**Date:** 2026-11-13
**Supersedes:** only the "HTML file embeds" clause of ADR-019 (see its amendment)
**Extends:** ADR-050 (sandboxed iframe pattern), ADR-084 (asset format table),
ADR-091 (Electron runtime)
**Relates:** ADR-105 (paste lanes), ADR-019 (single DOMPurify render sink)

---

## Context

A pasted chart, dashboard, or artifact is HTML with script. Rendering it means
executing code the user did not write, framed by the application that holds the
vault. The pre-Electron ceiling for this was a `srcdoc` iframe or the
`asset://` scheme; both are wrong for untrusted documents: `srcdoc` inherits the
embedder policy, and `asset://` today serves absolute paths verbatim with
`bypassCSP` (`apps/desktop/src/main/protocol.ts:11-50`), which makes it a file-read
primitive and a CSP escape hatch at once.

The app also has **no renderer CSP anywhere in `apps/desktop`** (verified: zero
matches for `Content-Security-Policy` or `frame-src`). Electron's security
checklist requires one, and a widget frame cannot be constrained by a parent
policy that does not exist.

Every probe claim below was measured on **Electron 45.2.1 / Chromium
156.0.8078.75, Linux X11**, not copied from another app's documentation. Claims
about the repo cite the file and line they were read from.

### Measured probe table

| Probe                                              | Result                                                                                                                      | Consequence                                                                                       |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `srcdoc` iframe under a CSP                        | Inherits the embedder CSP; inline script blocked; cannot be relaxed                                                         | `srcdoc` rejected as the widget container                                                         |
| Real-URL custom-scheme iframe (`widget://…`)       | Does **not** inherit the parent CSP; the response CSP applies                                                               | The widget document's own response CSP is the boundary                                            |
| Parent `frame-src` without the widget scheme       | Frame refused                                                                                                               | The renderer CSP must name `widget:`                                                              |
| `sandbox="allow-scripts"`                          | Opaque origin (`self.origin === "null"`), no storage, no parent DOM                                                         | Exactly the attribute set for untrusted HTML                                                      |
| `frame-ancestors app:` on the child                | Honoured; `'none'` blocks                                                                                                   | The ancestor must be a real origin — `file://` cannot provide one                                 |
| Cross-origin `fetch()` to a custom scheme          | Works when the scheme sets `corsEnabled: true` — which `asset://` does (`protocol.ts:11-18`), and the renderer relies on it | A widget's egress protection is `connect-src 'none'` alone, never the scheme privilege list       |
| `loadFile` in production (`src/main/index.ts:144`) | Renderer origin is `file://`                                                                                                | Probing `frame-ancestors app:` against a harness does not transfer; the origin itself must change |
| `clipboard.read()` in Electron main                | Exposes `text/plain`, `text/html`, and raw OS formats; Linux writes the source URL as `chromium/x-source-url`, raw UTF-8    | Paste ingest is host-side (ADR-105)                                                               |

The `corsEnabled` row is a correction: an earlier reading blamed the scheme list
for a "Cross origin requests are only supported for protocol schemes" error,
which came from a target scheme registered with `corsEnabled: false`.

## Decision

### 1. The renderer origin is `app://`

Register `app` with `protocol.registerSchemesAsPrivileged({ standard: true,
secure: true })` before `app.whenReady()`, serve the packaged renderer through
`protocol.handle('app', …)`, and load it with `loadURL('app://app/…')`.

- Production: origin `app://app`. Deep links, relative asset resolution, and
  every `loadFile` fallback in `src/main/index.ts` (lines 144 and 156) move to
  `loadURL`. A `file://` fallback may remain as a last resort and must be
  recorded as one.
- Development: the Vite server (`http://localhost:1425`) with a relaxed dev
  policy. Both policies are tested; neither is inferred from the other.

The origin is not cosmetic. It is the only way the app document can carry
response headers, and the only way a widget's `frame-ancestors` can name the app.

### 2. Production renderer CSP

Delivered as a response header from the `app` protocol handler, not a meta tag:

```
default-src 'none';
script-src 'self' 'wasm-unsafe-eval';
style-src 'self' 'unsafe-inline';
img-src 'self' asset: data: blob:;
media-src asset: blob:;
font-src 'self' data:;
connect-src 'self' asset:;
frame-src 'self' asset: widget:;
child-src 'self' blob:;
worker-src 'self' blob:;
object-src 'none';
base-uri 'none';
form-action 'none';
frame-ancestors 'none';
```

| Directive                                        | Why exactly this                                                                                                                                                                                                                            |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default-src 'none'`                             | Everything not named below is denied; new capabilities are deliberate                                                                                                                                                                       |
| `script-src 'self' 'wasm-unsafe-eval'`           | App bundle only; plugin WASM compiles in the renderer via Vite `?init` imports                                                                                                                                                              |
| `style-src 'self' 'unsafe-inline'`               | CM6 injects style elements at runtime                                                                                                                                                                                                       |
| `img-src 'self' asset: data: blob:`              | Vault media, KaTeX/Mermaid output, in-memory paste previews                                                                                                                                                                                 |
| `media-src asset: blob:`                          | Vault audio/video; no remote media                                                                                                                                                                                                          |
| `font-src 'self' data:`                          | Bundled and KaTeX fonts                                                                                                                                                                                                                     |
| `connect-src 'self' asset:`                      | No remote egress. `asset:` is required because the renderer `fetch`es vault bytes for clipboard image copy (`clipboardService.ts:79`), drawing export, and the image context menu; that reads existing files, it does not reach the network |
| `frame-src 'self' asset: widget:`                | App-origin leaf documents, plugin iframe leaves and the PDF asset leaf (`asset:`); sandboxed widgets (`widget:`)                                                                                                                                                       |
| `child-src 'self' blob:`                         | Legacy alias for `frame-src`/`worker-src`, which are both explicit here; it names the app's own documents and blob workers, not vault media                                                                                                 |
| `worker-src 'self' blob:`                        | Graph/search workers                                                                                                                                                                                                                        |
| `object-src`, `base-uri`, `form-action` `'none'` | No plugins, no base-URI rewriting, no form submission                                                                                                                                                                                       |
| `frame-ancestors 'none'`                         | The app document is never embedded                                                                                                                                                                                                          |

Dev adds the Vite origin and HMR WebSocket to `connect-src`, and inline script
for the HMR client. Any further dev relaxation is recorded next to this table;
prod never inherits a dev allowance.

Privileges are dropped, not added: `asset://` loses `bypassCSP`, so the policy
constrains that origin too.

### 3. `widget://` scheme privileges

```
standard: true, secure: true, corsEnabled: false
```

Nothing else. Never `bypassCSP`, `supportFetchAPI`, `allowServiceWorkers`, or
`stream` unless a later ADR proves it necessary and safe. The probe above shows
the privilege list is not the security boundary for network access —
`connect-src 'none'` in the widget CSP is.

### 4. Opaque id to validated path

The host is the only component that knows a filesystem path.

1. On an explicit user action, validate the vault-relative `.html` path:
   `canonicalize`, `starts_with(canonical vault root)`, `symlink_metadata` is not
   a symlink, extension is `html`.
2. Mint a random id and store `id → canonical path` in an in-memory map.
3. Serve `widget://<id>/index.html` by map lookup only. An unknown id, or any
   path other than `/index.html`, is a 404. The request path never reaches the
   filesystem.

The map is session state, not persistence: a note stores `![[widget.html|Title]]`,
never a widget URL. Ids are not durable and are re-minted on demand.

Response hygiene: static MIME only, no `Content-Disposition` derived from the
asset name, a 5 MB file cap at ingest (404 beyond), served through the
streaming/net path rather than a whole-file buffer. Widgets never auto-mount.

### 5. Sandbox attribute set

The frame carries exactly `sandbox="allow-scripts"` — no `allow-same-origin`, no
`allow-popups`, no `allow-forms`, no `allow-top-navigation`, no
`allow-downloads`. Its `src` is only ever `widget://<minted-id>/index.html`.

The PDF branch of `AssetViewer` is deliberately unsandboxed (PDFium is an
extension-host page and will not load sandboxed). Do not copy that attribute set
to the `html` branch.

### 6. Widget response CSP

Every `widget://` response carries:

```
default-src 'none';
script-src 'unsafe-inline';
style-src 'unsafe-inline';
img-src data: blob:;
media-src 'none';
connect-src 'none';
frame-src 'none';
child-src 'none';
worker-src 'none';
object-src 'none';
form-action 'none';
base-uri 'none';
frame-ancestors app:
```

- `'unsafe-inline'` for script and style is the widget's own bundle; a widget is
  a single self-contained document. There is no `'self'` script source, so
  nothing external loads.
- `img-src data: blob:` keeps charts working (canvas to blob URL, inline SVG);
  it does not permit a network image.
- `connect-src 'none'` is the egress gate. In dev, `frame-ancestors` names the
  Vite origin instead of `app:`; nothing else differs.
- In production the ancestor is `app://app`, which scheme-source `app:` matches.

### 7. Navigation guards

- `webContents.on('will-frame-navigate')` and `will-redirect`: allow only
  `widget://<minted-id>/…`; send `http(s)` to `shell.openExternal`; cancel
  everything else. Measured in a live frame: this guard is what stops a widget
  navigating itself to an unknown `widget://` id; an `http(s)` self-navigation is
  already blocked by the renderer CSP (`frame-src`) with `ERR_BLOCKED_BY_CSP`
  before the browser process is consulted, so the guard's `openExternal` branch
  is defence in depth. Either way no request leaves the app.
- The app window's `will-navigate`: deny every origin except the app's own; route
  `http(s)` to `shell.openExternal`. A pasted `<a href>` must not navigate the
  editor away.

### 8. Asset lane rules

- ADR-084 gains an `html` row. `resolveAsset` returns `null` for it; the only URL
  ever produced for an `html` asset is a `widget://<minted-id>` URL requested
  explicitly from the host. No `asset://` URL can be minted for `.html`, so the
  pre-existing file-read primitive is not extended to executed documents.
- Lane 2 of ADR-105 (static inline HTML) is **not** a widget: it enters the note
  as a raw HTML block and is sanitized by DOMPurify at the render sink (ADR-019).
- Lane 4 (HTML widget asset) is the only lane that reaches `widget://`.
- Widgets are self-contained: no vault-relative asset loading, no `postMessage`
  bridge to the app in v1. A widget that needs data is given it in its own bytes.

### 9. Placement

The note shows a card (`![[widget.html|Title]]`) that is cheap, React-free, and
styled with `--sat-*` tokens; no iframe exists in the document. The card's single
action asks the host for an id and opens the existing asset leaf, which mounts the
sandboxed frame. Inline iframe embeds in the note body are deferred until the card
proves demand.

## Consequences

- Untrusted HTML runs with an opaque origin, no storage, no parent DOM, no
  network, and no navigation — the measured `allow-scripts` envelope.
- The app gains its first real CSP, enforced on both `app://` and `asset://`.
- `asset://` keeps its role for vault media and plugin leaves but is no longer a
  CSP bypass; `html` never reaches it.
- Cost: the origin change touches every load path (deep links, relative assets,
  `loadFile` fallbacks) and must be tested in the packaged build, not a harness.
- **OOPIF, measured on Electron 45.2.1 / Linux X11** with the shipped scheme
  privileges, `frame-ancestors app:` and `sandbox="allow-scripts"`: the widget frame
  runs in its own renderer process (top frame process 4 / OS pid A vs widget frame
  process 5 / OS pid B, read from `WebFrameMain`). Widget CPU therefore cannot block
  the editor process in that configuration, so the `WebContentsView` fallback is not
  needed for availability. Windows, macOS and the packaged asar build were not
  measured; the claim is scoped to the configuration above.

## Alternatives rejected

| Alternative                                  | Why not                                                                                                 |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `srcdoc` iframe                              | Inherits the parent CSP and cannot be relaxed; measured blocked inline script                           |
| Serve `.html` from `asset://`                | Absolute paths and `bypassCSP` make it a file-read primitive; a pasted document would execute on it     |
| `<webview>`                                  | Deprecated, unsandboxed by default, its own process and API surface for no gain                         |
| `WebContentsView` for embedded cards         | A browser surface per card, no CSS/height integration with CM6; reserved for a full-pane need           |
| `sandbox="allow-scripts allow-same-origin"`  | Defeats the sandbox: same-origin access re-opens storage and parent reachability                        |
| Rely on the scheme privilege list for egress | Disproved by the probe: cross-origin fetch follows `corsEnabled`; `connect-src` is the gate             |
| Keep `file://` and use a meta-tag CSP        | `file://` cannot receive response headers and `frame-ancestors file:` gives the widget no real ancestor |

## Validation

- `app://` production boot, editor typing, Mermaid, KaTeX, plugin iframe leaf,
  PDF asset leaf, image and video embeds all work under the policy above, in the
  packaged build.
- Traversal (`%2e%2e`, absolute `/etc/passwd`), symlinked asset, unknown id, and
  an oversized file all 404.
- Navigation measured in a live `sandbox="allow-scripts"` frame (Electron 45.2.1,
  Linux X11), not a mocked event:
  - `location = 'widget://<unknown-id>/index.html'` fires `will-frame-navigate`,
    the guard cancels it, and the frame stays on its minted URL.
  - `location = 'https://example.com'` never reaches the guard: the renderer CSP
    blocks the load (`ERR_BLOCKED_BY_CSP`) and no request leaves, but the frame
    lands on the blocked URL instead of staying on the widget. A widget can
    therefore blank its own leaf; it cannot reach the network or the editor.
- The frame's `src` starts with `widget://` and the attribute is exactly
  `sandbox="allow-scripts"`; a negative test asserts no `asset://` src is ever
  produced for an `html` asset.
- `frame-ancestors` naming is verified in the packaged build, not a probe harness.
