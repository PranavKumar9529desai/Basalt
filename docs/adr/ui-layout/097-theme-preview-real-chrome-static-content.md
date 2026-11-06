# ADR-097: Theme preview fidelity — real chrome, static content

- **Status:** Accepted
- **Date:** 2026-11-07
- **Extends:** ADR-001 (SAT tokens), ADR-094 (palette engine), ADR-096 (token contract)
- **Related:** ADR-087 (workspace layout tree), ADR-092 (chrome ownership), ADR-030 (settings)

## Context

The theme picker circled the problem twice:

1. **The card drew the app instead of showing it.** A 36px tab strip next to
   unscaled 13px labels, an accent underline no tab has, three coloured dots as a
   status bar, a 16px radius with a double ring. Every element was sized by hand at
   a different ratio, which is exactly what makes a mock read as cartoon.
2. **Preview colours were wrong for derived roles.** `--sat-editor-heading1` was
   declared only on `:root`, and a custom property's computed value is substituted
   where it is *declared* — so inside a card carrying `data-theme`, headings, tags
   and table colours kept the *live* palette.

The obvious fix — mount the real `WorkspaceFrame` and the real slots — is what this
ADR rejects, for a measured reason.

## Decision

1. **Real chrome, static content.** The card renders the real `WorkspaceFrame`
   (band, hairline, ribbon seam, caption overlay) and the real `Ribbon` primitive.
   The three regions that would drag the feature graph into a modal are static
   replicas in `MiniWorkspace.tsx`: the file tree (vault store + virtualizer), the
   editor (a CodeMirror instance), the status bar (two store subscriptions).
2. **One scale, authored at window size.** The miniature is built at 1180×700 —
   the app's own pixel sizes from `chrome.*` — and displayed with `zoom`
   (Chromium reflows and keeps text crisp; `transform: scale` blurs). Card width is
   720px, so every hairline, icon and row shrinks by the same factor.
3. **Geometry is pinned to the tokens.** `mini-geometry.ts` holds the numbers and a
   test asserts each against `packages/theme/tokens/component.json`, so a chrome
   change cannot leave the preview drawing an older window.
4. **Affordance is an overlay, not a button root.** A `<button>` cannot legally
   contain the ribbon's real buttons, so the card is a plain element with an
   absolutely-positioned button as its hit surface; the miniature below it is
   `inert` and `aria-hidden`, so no chrome enters the tab order or the a11y tree.
5. **Aliases are re-declared under `[data-theme]`** (emitted before the per-theme
   blocks so real overrides still win), which is what makes any themed subtree —
   card, split preview, plugin frame — resolve derived roles against its own
   palette.

## Cost, measured

| variant | nodes / card | 7 cards mount + layout |
| --- | --- | --- |
| chrome only (frame + ribbon + replicas) | **208** | **14.4 ms** |
| the same with ~2,400 nodes of note content injected per card | 2,698 | 158.8 ms |

Content dominates by ~10×, and that measurement excludes what a real editor adds on
top: a `new EditorView` per mount (`features/editor/components/Host.tsx:34`), the
markdown parser, decoration pipeline, and — the part that would hurt most — every
card subscribing to `useActiveNoteStore` / `useTabsStore`, so the picker would
re-render on each keystroke in the workspace behind it.

## Consequences

- Chrome changes propagate to the preview automatically; a *content* change still
  has to be mirrored in `MiniWorkspace`, which is why the parity test exists.
- Seven cards cost ~1.5k nodes and ~15 ms, so the picker stays inside the modal's
  animation budget.
- The card cannot preview interactive behaviour (hover, toolbar) — accepted; it is a
  colour and hierarchy preview, not a demo.

## Validation

- `theme-preview` suite: 16 tests, including "wraps static content in the real frame
  and ribbon" (`.sat-ribbon`, `.sat-header-band` present), "keeps the miniature out
  of the tab order", and the geometry↔token parity assertion.
- Chromium render of the real composition (Tailwind compiled from the renderer's
  entry) matches the app's band height, ribbon width, tab fillets and status row.
