# 11 — Widget card in the note

**Type:** task
**Status:** resolved
**Blocked by:** 05, 16

## Question

What does `![[widget.html|Title]]` render as in the editor, and how does clicking it
reach the sandbox without ever handing the renderer an `asset://` URL?

## Context

The card must be cheap: no iframe in the document, stable height for CM6's height
map, existing `--sat-*` tokens and shadcn primitives. Embed dispatch lives in
`packages/editor/src/input/embed-media.ts`; the asset table (ADR-084) gains one row.

## Design (normative)

- `html` is added to `crates/basalt-types/src/asset_format.rs` as a kind that is
  **not embeddable via `asset://`**. `resolveAsset` (`useViewServices.ts:219-240`)
  must return `null` for it; the only URL ever produced for an `html` asset is a
  `widget://<minted-id>` URL requested explicitly from the host.
- The card shows type, size, title, and a single action that mints the id and opens
  the asset leaf. Pasting never auto-runs anything.
- Cursor-aware reveal shows the raw wikilink source, matching the html-block widget.

## Done when

- Asset table row added and the generated TS copy regenerated
  (`bun run check:asset-formats` clean).
- A test proves `resolveAsset("x.html") === null` and that the card's action asks the
  host for a widget id rather than a path.
- Card renders in live preview and reading mode; no iframe exists until the action;
  visual check recorded as a screenshot.

## Runtime constraint (verified)

`packages/editor` is pure CM6 with no React tree inside widget DOM
(`embed-media.ts` builds `document.createElement` nodes; `apps/desktop/README.md:274`
requires the keystroke path to stay React-free). The card is therefore **native DOM
styled with `--sat-*` tokens** — not shadcn/React primitives. Strike any earlier
"existing shadcn primitives" wording.

## Answer

`html` row added (Document / text/html / in-app) and the TS table regenerated;
`resolveAsset` returns `null` for html *before* the in-app gate, so no `asset://` URL
can ever be produced for a widget. The card is native DOM in both reading mode and
live preview (no iframe, resolver never called, cursor-aware raw reveal), with the
Open action calling `openLinkFacet`.

Deviation: byte size is not on the card — a CM6 inline widget has no synchronous stat
source, and an async stat per card would break the cheap/stable-height invariant. Size
belongs to the leaf chrome in ticket 12.

Commit `99fed280`; the mint transport (`host_widget_mint` + `platform.mintWidget`)
landed with `f0c40456`.
