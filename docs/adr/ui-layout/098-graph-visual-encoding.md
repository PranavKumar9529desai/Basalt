# ADR-098: Graph visual encoding — ink tiers, silhouette, and a derived series

- **Status:** Accepted
- **Date:** 2026-11-13
- **Extends:** ADR-014 (graph view architecture), ADR-031 (graph split)
- **Contract:** ADR-093 (contrast gates), ADR-094 (palette engine), ADR-096 (token contract)
- **Related:** ADR-095 (type scale)

## Context

The graph encoded node **type** with borrowed status hues:

| graph token | resolved to | problem |
| --- | --- | --- |
| `graph.tag` | `state.success` | prose tags are `tag.color` (accent); the same concept had two colours, and "success" is not a tag |
| `graph.attachment` | `state.warning` | status role used as identity; a file painted as a warning |
| `graph.unresolved` | `text.faint`, then ×0.5 composited over the canvas in JS | the faintest text tier halved again, below every floor in the system |
| `graph.edge` | `layout.border` | a hairline **separator** reused as graph ink, with no contrast pair at all |
| categorical `tag[]` | `[accent-fill, success, warning, danger, info, text-primary]` | status hues used as a categorical series: unequal L*, no distinctness gate, red reads as an error |

Nothing in the build could notice: graph tokens inherited contrast only by
accident, and the categorical series was authored, not derived.

## Decision

### 1. Type is a silhouette, not a hue

A node's colour carries **ink level**, never type. `nodeTypeOf` in
`features/graph/lib/themeColors.ts` is the single priority (tag > unresolved >
attachment > folder > note) shared by `buildColorArray` and `buildNodeTypes`, so
colour and glyph cannot disagree. The enum is uploaded once per rebuild through
the existing per-node float attribute; `FRAG_POINTS` draws:

| glyph | type | fill |
| --- | --- | --- |
| disc | note, tag | `graph.node` / `graph.tag` (accent) |
| rounded square | folder | `graph.node` |
| diamond | attachment | `graph.node` |
| ring | unresolved | `graph.node` (stroke, outer 0.94r, stroke 0.24r) |

The glyphs fit inside the point sprite, so `gl_PointSize`, the degree-based size
law, and the GPU pick radius are untouched. Size keeps exactly one meaning:
importance.

### 2. Graph ink comes from the ladder, in plain hex

- `graph.edge` is derived in `packages/theme/palette/derive.ts` as the L* step
  from the canvas toward `text.muted` — 50% in dark, 30% in light, because APCA
  is asymmetric by polarity. It is a plain hex, so it is gated and never travels
  through `color-mix(var())` (the Canvas 2D label resolver rejects that).
- `graph.tag` and `graph.hoverFill` alias `accent.fill` — the full-chroma brand
  role the palette engine reserves for fills (ADR-094). A graph tag is the same
  brand family as a prose tag chip; `tag.color` (the text glyph) is deliberately
  not reused for a large disc.
- `graph.hoverRing` aliases `text.primary`, not the canvas: a rim in canvas ink
  merges with the background at the glyph edge, so the hovered node looks
  shrunken instead of highlighted. The rim is gated by ΔL* against the fill,
  because APCA understates a light rim on a saturated fill.
- `graph.node` aliases `text.muted`, so the graph follows the user's contrast
  preference; `graph.label` aliases `text.primary`.

### 3. Categorical modes use a derived series

Tag/folder/cluster modes remain opt-in. Their buckets come from
`graph.series-1…6`, derived from the theme seed at 60° hue spacing (starting 30°
off the accent, so a bucket never looks like a tag), one chroma, and **one APCA
floor on the canvas**. Status roles are never a categorical palette.

## Consequences

- `gates.ts` now measures `graph.node|label|tag|edge|series-1…6 /
  editor.background` (49 contrast pairs) plus `graph.hoverRing → graph.hoverFill`
  as a ΔL* depth pair — 53 pairs × 38 themes. Node/label ink keeps the text
  floors; tag fills use APCA's 35 Lc graphic band (stricter than the 30
  state-badge floor); edges use 18/25 because APCA is a text metric and the pair
  is a regression ratchet, not a design target.
- Attachments and unresolved links are told apart by shape, so the Color panel
  carries a five-glyph legend. Without the legend the grammar is learnable only
  by hovering.
- The contrast preference moves node/label ink (text aliases) but not series or
  edges (build-time hexes). That is deliberate: hue identity must not shift under
  a readability setting.
- User-defined colour groups still accept arbitrary hex; that is user content,
  not a system role.

## Verification

- `packages/theme`: `38 themes × 53 pairs (49 contrast + 4 depth) — 0 below floor, 0 new, 38 themes fully clean`;
  distinctness gate clean.
- `packages/graph/tests/shaders-compile.test.ts` compiles `VERT_SCENE`,
  `VERT_SCENE_TEX`, and `FRAG_POINTS` (glslang).
- `themeColors.test.ts` pins the type priority, the type array, and the
  colour/shape agreement; `graphData.test.ts` still pins folder nodes on the node
  ink.
- Visual matrix: dark/light, nord/monokai, contrast −1/0/+1, min/max zoom, hover
  on every glyph, all four colour modes.
