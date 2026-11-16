# ADR-098: Graph visual parity — Obsidian fills, hover ring, and derived ink

- **Status:** Accepted
- **Date:** 2026-11-16 (supersedes the 2026-11-13 silhouette encoding)
- **Extends:** ADR-014 (graph view architecture), ADR-031 (graph split)
- **Contract:** ADR-093 (contrast gates), ADR-094 (palette engine), ADR-096 (token contract)
- **Related:** ADR-095 (type scale)

## Context

The graph is meant to read as Obsidian's graph. The recovered 1.14.4 bundle is
the reference:

- `p$.getFillColor()` (`entry.js:147613`) — highlight → focused → explicit
  colour → tag → unresolved → attachment → fill.
- `p$.initGraphics`/`render` (`entry.js:147444`, `147527`) — every node is one
  `PIXI.Graphics` circle; type never changes the shape.
- `raw/app.css` (`--graph-*` at 2309-2316, `.graph-view.color-*` at
  16750-16803) — `graph-text: text-normal`, `graph-line: color-base-35`,
  `graph-node: text-muted`, `graph-node-unresolved: text-faint` with
  `opacity: 0.5`, `graph-node-focused: text-accent`, `graph-node-tag:
  color-green`, `graph-node-attachment: color-yellow`.

A 2026-11-13 change replaced those type hues with a silhouette grammar
(disc/square/diamond/ring). It fixed the semantic misuse of status tokens, but
it also changed what the user sees: folder squares, attachment diamonds,
unresolved rings, and no green tag nodes. Basalt is a parity product first, so
the type grammar goes back to Obsidian's.

## Decision

### 1. Every node is a disc; type rides the fill

`nodeTypeOf`/`buildNodeTypes` and the `aType` vertex attribute are deleted.
`colorFor` in `features/graph/lib/themeColors.ts` follows Obsidian's priority:
focused path (Basalt's local-graph focus), explicit colour group, tag,
unresolved, attachment, note fill. Type hues apply in every colour mode; only
note-like nodes are bucketed by the categorical series.

| graph token | resolves to | Obsidian role |
| --- | --- | --- |
| `graph.node` | `text.muted` | `--graph-node` |
| `graph.nodeFocused` | `accent.primary` | `--graph-node-focused` |
| `graph.tag` | `accent.green` | `--graph-node-tag` |
| `graph.attachment` | `accent.yellow` | `--graph-node-attachment` |
| `graph.unresolved` | `text.faint`, composited at 50% over the canvas | `--graph-node-unresolved`, `opacity: 0.5` |
| `graph.label` | `text.primary` | `--graph-text` |
| `graph.hoverFill` | `accent.fill` | `--interactive-accent` (`color-fill-highlight`) |
| `graph.hoverRing` | `accent.primary` | `--graph-node-focused` (`color-circle`) |
| `graph.edge` | derived neutral step from the ladder | `--graph-line` (`color-base-35`) |

### 2. Hover is Obsidian's ring, not a rim inside the fill

The highlighted node takes `hoverFill` and a ring in `hoverRing` at
`E = max(1, sqrt(scale))` CSS px, centred on the circle edge (`lineStyle(E)` at
`c + E/2`). The point sprite grows by the ring width for that node only, so half
the band lands on the canvas — the ring stays visible even when it is close to
the fill in a light theme. Unrelated nodes fade to `e = 0.2`; neighbours keep
their own fill (Obsidian only lifts the incident edges).

Basalt keeps `uHoverInk = 0.55` for light themes on incident edges; the evidence
in `entry.js` is alpha 1, but a full alpha accent starburst on a white canvas is
unreadable, and the gate cannot measure a transient hover wash.

### 3. What stays Basalt-specific

- Folder nodes do not exist in Obsidian's graph. They draw as discs in
  `graph.node`; the folder colour mode still buckets them by path and folder
  edges stay at 0.7 ink as a hierarchy cue.
- Color modes (single/tag/folder/cluster) and the six-hue
  `graph.series-1…6` ramp remain, since Obsidian has no mode selector.
- The hover ring's per-frame tint easing (`t$`, 10%/frame) is not ported;
  colors snap per frame, which is identical once settled.

## Consequences

- `gates.ts` measures 55 pairs: node/label/nodeFocused keep text floors, tag and
  attachment use the 35 Lc graphic band, unresolved is gated at the faint floor
  (the 50% composite is deliberate and lives in the renderer), edges stay a
  18/25 ratchet. The old `hoverRing/hoverFill` depth pair is gone: the ring now
  straddles the canvas, so its own `nodeFocused/editor.background` pair is the
  meaningful gate.
- Removing the legend and glyph enum also removes the `aType` buffer, upload,
  and fragment SDF branches — fewer per-node bytes and a smaller shader.
- Reset of the silence: a node's colour is identity again; do not re-use status
  hues (`state.success`, `state.warning`) for it.

## Verification

- `packages/theme`: `38 themes × 55 pairs — 0 below floor, 0 new, 38 themes
  fully clean`.
- `packages/graph/tests/shaders-compile.test.ts` compiles `VERT_SCENE`,
  `VERT_SCENE_TEX`, and `FRAG_POINTS` (glslang).
- `themeColors.test.ts` pins the fill priority, the unresolved 50% composite,
  type-over-mode precedence, and colour-group/focus precedence.
