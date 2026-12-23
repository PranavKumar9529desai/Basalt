# ADR-0149: Lensed Graph Map for Large Vaults

- **Status:** proposed
- **Date:** 2026-12-23
- **Cost claims:** yes
- **Amends:** [ADR-0014](0014-graph-view.md), [ADR-0148](0148-native-graph-session.md)

## Decision

Obsidian-parity force physics remains the `Classic` graph mode for small graphs and local graphs, but it is not the large-graph engine. Above the Classic complexity threshold, the graph renders a **graph map**: a Rust-owned hierarchy over a user-selected **lens** (Folders, Tags or Communities) whose visible units are labelled **areas**, aggregate **area links** and named anchor notes. Individual notes and exact links appear only inside expanded areas.

### Mode selection

- Modes are `Auto`, `Classic`, and `Map`. `Auto` uses `Classic` while visible notes are at most ~5,000 **and** visible edges are at most ~12,000; otherwise it switches to `Map`.
- Hysteresis returns `Auto` to `Classic` only below ~4,000 visible notes and ~9,000 visible edges. The constants are initial measured defaults recorded here and revisited through benchmark evidence, not a user-facing threshold slider.
- A manual `Classic` or `Map` override always wins and is persisted per vault. Explicit `Map` is selectable below the threshold as an opt-in preview; explicit `Classic` remains available on large vaults as an escape hatch.
- Local graphs always use `Classic`.
- The existing `Clustered` mode is deleted. Persisted `layoutMode: "clustered"` migrates to `"auto"` in one explicit persisted-data migration.
- Crossing between Classic and Map switches immediately, shows a persistent `Classic` / `Map · N notes` indicator, and focuses the active/search note when present or fits the new layout otherwise.

### Lenses, areas and hierarchy

- v1 provides three lenses: **Folders**, **Tags**, and **Communities**. An automatic initial lens chooses Folders when at least half of visible notes live in non-root folders, otherwise Tags when at least 80% of visible notes carry a tag, otherwise Communities. The user's last explicit lens choice is remembered per vault.
- **Folders** follow the vault path tree; root-level notes form an explicit `Root` area; nested folders are child areas.
- **Tags** follow the slash-separated tag tree (`a/b` is a child of `a`). Membership is overlapping and truthful: a note belongs to every tag area it carries, including ancestor tags; there is no invented primary tag. Untagged notes form an explicit `Untagged` aggregate.
- **Communities** are derived by deterministic Louvain/Leiden modularity clustering, recursively split until each community contains at most ~500 visible notes (depth at most 4), and always carry a visible `derived` provenance badge. Folder and Tag area identities are their path or tag key; community hierarchy/layout is recomputed per topology revision.
- Derived community labels are chosen from evidence in order: dominant member folder/tag names, then top title keywords, falling back to `Community N`. Provenance chips are shown on hover/selection; a derived label is never presented as a folder or tag fact.
- The overview rolls up excess small sibling groups so roughly 20–300 areas are shown. Excess groups become explicit parent/`Other (n)` aggregates, never silently dropped.
- Orphans, unresolved targets and attachments are explicit aggregates under Map filters instead of an outer ring.

### What Map mode shows

- Map is strictly 2D top-down pan/zoom in v1; no 3D tilt/orbit.
- Overview renders structured area glyphs (shape/size by member count and degree, semantic lens colour with colour-group overrides), area labels, membership counts and provenance, plus a weighted backbone of aggregated undirected area links. There are no leaf nodes or exact leaf edges at overview, no arrowheads, and no unlabeled constellation/nebula fake hubs.
- Only **note-to-note wikilinks** create area links. Tag membership and folder containment are grouping, not links. Link weight is the number of directed crossing wikilink references; when Tag memberships overlap, a reference contributes to every area pair formed by its endpoint memberships. Exact contributing note pairs are shown on hover/area card.
- Overview area links show roughly the top 3–5 weighted neighbours per area plus edges above an adaptive weight threshold, capped near twice the area count, always including links touching the hovered/selected/active area. All aggregate links remain available in the area card.
- **Anchor notes** are real notes promoted by measured link degree/centrality, boosted by cross-area links, tie-broken by path; active, focused and searched notes are always promoted. Up to the top three anchors appear as named satellites when an area is hovered, selected or expanded, and in the area card. **Hub** notes are defined by measured high degree/centrality. **Bridge notes** rank by measured count of distinct cross-area neighbours/links, then degree, then path, and populate the Top Anchors/Bridges list with hubs.
- The Map UI lives inside the graph leaf and its existing right-side controls panel: Filters and Groups remain; a Map section (lens switcher, Reset layout) replaces Classic-only Forces/Animate controls while Map is active; a collapsible summary (visible notes, areas, links, orphans, unresolved, attachments) and Top Anchors/Bridges block lives in that panel; area cards are hover/selection popovers. No new workspace pane, route or panel is added.
- Classic-only controls (force sliders, text fade threshold, Overview landmarks, timelapse/Animate) are hidden or disabled in Map v1 rather than pretending they apply; timelapse stays Classic-only.
- Filters evaluate the leaf set before grouping: `Orphans`, `Attachments`, and `Existing files only` apply normally. Classic `Tags`/folder-node display toggles are classic-only; Folder and Tag lenses remain available from vault metadata regardless.

### Semantic zoom, interaction and physics

- The Map is map-first with continuous semantic zoom **and** click-to-expand. Zooming past an area's level threshold auto-expands areas intersecting the viewport/focus point while the visible-note budget allows; click pins/forces expansion; zooming out collapses auto-expanded areas; auto-expansions yield least-recently-focused first when the budget is tight. Search, active note, backlinks and explicit focus auto-expand the ancestor path.
- Clicking an area selects and pin-expands it one level; clicking it again when expanded collapses and unpins it. Hovering previews its card; right-click opens an area context menu. Clicking an anchor note or a visible leaf note opens that note exactly as Classic does.
- An area may expand one lens level at a time (subfolders, child tags, subcommunities). Areas above ~500 notes auto-subdivide before individual notes are revealed.
- Expanded areas render exact internal note nodes and links inside the area, using the Classic force model restricted to its member notes and internal links around the area's map position. Cross-area links apply no force. Collapsing releases the local simulation; expanding again uses the cached local layout while the leaf remains open.
- Cross-area links on an expanded area appear as aggregated boundary badges/stubs grouped per target area with counts; clicking one focuses/jumps to that target area. Exact cross-area links appear only in hover/search context, never as dangling lines to hidden leaves.
- The coarse area-graph layout is deterministic ForceAtlas2 in LinLog attraction mode (deterministic seed) run only on the 20–300 areas, cached, and free of global leaf simulation. Dragging an area pins its position for the session; `Reset layout` restores the cached deterministic layout.
- On lens switch, recompute the new lens's deterministic layout, collapse prior expansions, and re-focus the active/search note by expanding its path in the new lens. On filter, revision or topology changes, preserve camera, lens, pinned expansions and selection by stable keys while recomputing affected hierarchy/layout, without remounting the leaf.

### Ownership, transport and caching

- Rust owns the full graph, lens selection/hierarchy, area labels/provenance, anchor/hub/bridge metrics, coarse FA2 layout, and LOD draw data. Map mode sends only the current LOD scene (areas, area links, anchors, expanded-note slices) over the native graph-session path; the renderer never receives all 25k nodes and edges in Map mode.
- Rendering stays on the existing single WebGL2 renderer. v1 adds no `@cosmos.gl/graph` dependency, no WebGPU compute, no GPU leaf simulation and no Cosmos-style GPU force kernel; Cosmos/Cosmograph and GraphMaps principles (semantic layers, aggregation, draw budgets, sampled/aggregated links) inform the model rather than the dependency stack.
- Hierarchy, labels and coarse layout are cached in memory per vault session keyed by graph revision/topology hash. Disk persistence in `VaultDb` is deferred until cold-open/relayout measurement shows it is worthwhile.

### Budgets and acceptance gates

Initial performance gates, with cost claims pending a committed verification archive before status can move to `accepted`:

- 25k visible notes: overview at most ~300 areas and ~600 area links with zero leaf nodes or exact leaf links; an expanded set at most ~5,000 visible leaf notes and ~20,000 exact leaf edges; 60 fps pan/zoom/expand on the reference machine.
- Hierarchy and coarse map layout are built once per topology revision (target ≤200 ms at 25k), then served from the in-memory cache.
- 100k visible notes still produce a usable overview under the same overview area/link caps (detail may be coarser/slower).

Semantic acceptance uses the real 1k `obsidian` vault and planted 5k/25k vaults with known folder/tag/community structure and known hubs, bridges, orphans, unresolved targets and attachments. `temp_vault_1` is used only for performance/pathology testing. Gates assert exact Folder/Tag area counts, Community recovery on planted communities (ARI/NMI ≥0.85), exact orphan/unresolved/attachment counts, and planted bridge notes appearing in the Top Bridges set.

### v1 scope and deferred work

v1 includes the Map mode, `Auto/Classic/Map` and hysteresis, Folder/Tag/Community lenses, deterministic Rust hierarchy and FA2-LinLog coarse layout, overview areas/area links/provenance, semantic zoom and click/pin expansion, local Classic physics, boundary stubs, search/active auto-expansion, area cards, summary and Top Anchors/Bridges, drag/reset, in-memory cache, semantic and performance gates, `Clustered` removal, and persisted `clustered → auto` migration.

Explicit non-goals for v1: 3D, WebGPU/GPU compute leaf simulation, `@cosmos.gl/graph`, persisted map layout on disk, timelapse in Map, global leaf physics, plugin APIs, and any new route/pane.

## Considered Options

- **Keep Obsidian physics as the only engine above 5k:** Rejected. The all-node/all-edge force graph saturates into an unreadable hairball, and hierarchy/labels cannot rescue 25k–100k raw node dots.
- **Keep tuning the previous `Clustered` mode / flat FA2 clustering:** Rejected. It produced clean-looking but unlabelled blobs with artificial outer rings and hubs imposed by layout rather than verified data; the synthetic 25k vault has no semantic 20–30-hub structure to reveal.
- **Use `@cosmos.gl/graph` or Cosmograph directly as a second engine:** Rejected for v1. It adds a JS/WebGL engine outside the Rust `graph session`, duplicates picking/labels/theme logic, and still requires a semantic hierarchy for an overview. Borrow its principles instead.
- **WebGPU compute shaders for all 25k–100k nodes:** Deferred. Hierarchical aggregation bounds the live set; WebGPU adds platform/driver and dual-engine risk without solving information density.
- **Assign each note to a primary tag / allow unverified communities as fact:** Rejected. Tag membership is overlapping; communities are derived and must be labelled/provenanced and validated.
- **Radial or grid packing for coarse layout:** Rejected in favour of deterministic ForceAtlas2 LinLog, which separates clusters without leaf-level simulation.
- **Persist map layout in `VaultDb` immediately:** Deferred until cold-open/relayout measurement shows a need; in-memory per-session caching first.
