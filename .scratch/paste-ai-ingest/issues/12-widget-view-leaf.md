# 12 — Widget view in the asset leaf

**Type:** task
**Status:** resolved
**Blocked by:** 10, 11, 16

## Question

What does the sandboxed view look like, what URL may it mount, and what cannot it do?

## Context

`AssetView.tsx` receives `asset://` URLs today and `AssetViewer` mounts an
**unsandboxed** iframe for PDF. Copying that pattern for `html` would execute pasted
code as a normal document on a privileged origin that can `fetch()` arbitrary local
files (`corsEnabled: true`, `bypassCSP: true`).

## Design (normative)

- The html branch mounts `<iframe sandbox="allow-scripts" src="widget://<minted-id>/index.html">`.
  It must not use `resolveAsset`, and `resolveAsset` must not be able to produce a
  URL for an html asset (ticket 11).
- Persistent chrome: kind, "sandboxed", "no network", source toggle, reload. No
  `postMessage` bridge in this ticket.
- Widgets are mounted only in a leaf, only on an explicit action, and never alongside
  a second copy of themselves.

## Done when

- Opening an `.html` asset from the file tree or a card mounts the sandboxed frame.
- Tests assert the frame's `src` starts with `widget://` and has
  `sandbox="allow-scripts"`; a negative test asserts no `asset://` src is ever produced.
- Source view shows the verbatim file; reload re-mounts; Escape leaves the frame
  without trapping focus.
- `bunx tsc --noEmit` and `bun run lint` clean.

## Verified file shape

- `app-shell/views/AssetView.tsx` is a ~30-line leaf: it resolves a URL with
  `services.resolveAsset(tab.path)` and passes it to `AssetViewer`. It must branch
  for the `html` kind and pass a **widget** URL instead.
- The iframe lives in `packages/ui/src/components/asset-viewer/AssetViewer.tsx`
  (`AssetViewerProps.url`, `kind: "image" | "audio" | "video" | "pdf" | "document" | "other"`).
  Add an `html` kind + an iframe branch there; it stays presentational (prop in, DOM
  out, no host calls, no id minting). The PDF branch there is deliberately unsandboxed
  — do not copy that attribute set.
- `classifyMediaExtension` (from `@workspace/ui`) must classify `html` for the leaf to
  route it; that mapping follows the ADR-084 table, so it is a table edit plus regen.

## Execution notes (prepared while 10/11 land)

- The leaf receives a tab path, not a URL. `resolveAsset` will return `null` for
  `html` (ticket 11), so the leaf must ask the host for a minted widget URL
  (`host_widget_mint`, added by ticket 11) and hold it in component state.
- `packages/ui/src/components/asset-viewer/AssetViewer.tsx` is presentational: add a
  `widgetUrl?: string` prop and an `html` branch that renders
  `<iframe sandbox="allow-scripts" src={widgetUrl}>` plus the persistent chrome
  (kind, "sandboxed", "no network", source toggle, reload). It must not mint or call
  the host.
- `kind` stays `Document` in the asset table; branch on `extensionOf(path) === "html"`,
  not on a new `AssetKind`, so the generated union does not grow for one row.
- Tests: frame `src` starts with `widget://` and carries `sandbox="allow-scripts"`; a
  negative test asserts no `asset://` URL is ever produced for an `html` path.

## Answer

`AssetView` branches on `extensionOf(tab.path) === "html"` before calling
`resolveAsset` and renders a new `HtmlWidgetView` leaf, which mints through
`platform.mintWidget` (loading | ready | unavailable) and passes the URL down.
`AssetViewer` gained an optional `widgetUrl` and an `html` branch that renders
`<iframe sandbox="allow-scripts" src={widgetUrl}>`, ignoring its `url` prop entirely —
so no `asset://` URL can reach the frame even if one were produced.

Chrome (kind, sandboxed, no-network, Source/Preview toggle rendering the raw file in
a `<pre>`, Reload by remount key) lives in the leaf because it holds state. Escape
releases host focus out of the frame; keys typed inside the frame cannot cross the
sandbox without a bridge, which v1 does not have. 15 vitest cases, tsc and oxlint
clean. Commit `09a744fc`.
