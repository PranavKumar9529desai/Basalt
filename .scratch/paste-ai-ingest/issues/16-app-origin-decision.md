# 16 — Renderer origin for CSP enforcement (HITL decision)

**Type:** grilling
**Status:** resolved
**Blocked by:** none

## Question

Which origin does the shipped renderer run on, so that a CSP can exist at all and
`frame-ancestors` can name a real ancestor?

## Context

Measured in the repo: production loads via `mainWindow.loadFile(...)`
(`src/main/index.ts:144`), i.e. origin `file://`; dev loads `http://localhost:1425`.
A `file://` origin cannot receive response headers from a protocol handler and
`onHeadersReceived` is unreliable for it, so ticket 01's "CSP from the app protocol
handler" cannot work as written. The probe that validated `frame-ancestors app:`
ran against an `app://` harness, not the app — so the measurement does not transfer.

Options: (a) register an `app://` standard+secure scheme and load the packaged
renderer from it, giving real headers and `frame-ancestors app:`; (b) keep `file://`
and deliver the CSP by meta tag, with `frame-ancestors file:`; (c) `app://` in prod,
dev server in dev, with both policies tested.

## Done when

- The origin decision is made and recorded, including what it costs (deep links,
  relative asset paths, dev HMR, `asset://` interactions).
- Tickets 01 and 10 are updated to the chosen mechanism; the map's measured-facts
  block drops the untransferable `app:` claim.

## Answer

**Option (a): register an `app://` standard+secure scheme and load the packaged
renderer from it.** Decided by the human 2026-11-13.

Consequences now binding on other tickets:
- The renderer origin becomes `app://app` in production, giving response headers, a
  real `frame-ancestors app:` ancestor, and a CSP that constrains rather than decorates.
- Dev stays on the Vite server (`http://localhost:1425`) with a relaxed dev CSP; both
  policies must be tested (ticket 01).
- Relative asset resolution, deep links, and every `loadFile` fallback path in
  `src/main/index.ts` (lines 144, 156) must move to `loadURL('app://...')`; the
  `file://` fallback stays only as a last resort and is recorded as such.
- `asset://` keeps its role for vault media, but `bypassCSP` is dropped (ticket 01) so
  the new policy actually applies.
- Tickets 01 and 10 must be written against `app://`, not a harness.
