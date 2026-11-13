# 01 — Renderer CSP baseline

**Type:** task
**Status:** claimed
**Blocked by:** none

## Question

What exactly must Basalt's production renderer CSP allow so that every existing
surface keeps working, and what must stay relaxed in dev for Vite HMR?

## Context

`apps/desktop` has no CSP of any kind today (verified: zero matches for
`Content-Security-Policy`/`frame-src`). Electron checklist item 7 requires one.
The widget lane (ticket 10) cannot land without `frame-src` naming `widget:`.
Known constraints from reading the app: `frame-src` needs `asset:` (plugin iframe
leaves, PDF asset leaf); `style-src` needs `'unsafe-inline'` (CM6 injects styles);
`img-src` needs `asset:`, `data:`, `blob:`; WASM loads via Vite `?init` imports.

## Done when

- A dev/prod split exists, delivered as a response header from the `app`/asset
  protocol handler (or `onHeadersReceived`), not a static meta tag.
- Prod CSP enumerated with a one-line justification per directive in the ADR draft.
- Verified working: app boot, editor typing, Mermaid, KaTeX, plugin iframe leaf,
  PDF asset leaf, image/video embeds.
- `bun run lint && bunx tsc --noEmit` clean.

## Security constraints (from independent review)

- Drop `bypassCSP` from the `asset` scheme and enumerate `asset:` where it is
  actually used (`img-src`, `media-src`, `frame-src`); with `bypassCSP` the new CSP
  constrains nothing on that origin.
- Add a `will-navigate` handler: deny everything except the app's own origin,
  route `http(s)` to `shell.openExternal`. `window.ts` has only
  `setWindowOpenHandler` today, so a pasted `<a href>` can navigate the app away.
- Delivery mechanism is gated by ticket 16 (`file://` cannot carry response headers).
- Remote images with no allowlist match must not silently become broken embeds:
  the `img-src` decision (no `https:` plus an explicit load affordance, vs accepting
  render-time egress) is part of this ticket's done-when.
- Dev/prod split must be explicit: dev needs `ws:`/inline for HMR, prod must not.
