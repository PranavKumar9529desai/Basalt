---
sidebar_position: 15
---

# Graph View

Graph View renders your vault as an interactive force-directed network. Notes,
leaf documents (canvas, drawing, kanban, calendar), tags, attachments and
unresolved links appear as nodes, and links between them become edges.

The layout and filtering run in a native Rust graph session (`crates/basalt-graph`)
and the scene is drawn by the WebGL2 renderer in `packages/graph`. It is not a
WebAssembly simulation.

---

## Opening the graph

- **Global graph** — use the ribbon action **Open graph view** or the command
  palette command **Graph: Open Graph View** (`graph:open`, `Cmd/Ctrl+G`). It
  opens in a new graph leaf.
- **Local graph** — with a note active, run **Graph: Open Local Graph for Active
  Note** (`graph:open-local`). Or right-click a note in the global graph and
  choose **Open Local Graph** / **Expand neighborhood**. There is no separate
  Backlinks & Local Graph side panel: a local graph is another graph leaf.

---

## Navigating and inspecting

| Action | Gesture |
| :--- | :--- |
| Pan | Drag empty background; the pan glides briefly on release. Held arrow keys pan (hold `Shift` for faster panning). |
| Zoom | Mouse wheel or trackpad, anchored at the pointer. Held `+` / `-` zoom (hold `Shift` for faster steps). |
| Move a node | Drag it; the node is pinned under the pointer while dragging and releases on pointer-up or window blur. |
| Open a note | Click a note node. `Cmd/Ctrl`-click opens it in a new tab; `Cmd/Ctrl+Alt`-click opens a split. |
| Tag click | Clicking a tag node sets the search filter to `tag:<tag>`. |
| Hover | Hovering a node highlights it, its neighbors and incident edges, and dims the rest. Hovering a note also shows a text excerpt tooltip. |
| Zoom out overview | Zooming far out fades labels; label placement is collision-free and prioritizes focused nodes and neighbors. |

Right-click menus:

- **Note:** Open, Open in New Tab, Center in Graph, Open Local Graph, Expand
  neighborhood.
- **Folder:** Reveal in Files, Center in Graph, Open Local Graph, Expand
  neighborhood.
- **Tag:** Filter by tag, Center in Graph.

---

## Graph controls

The top-right toolbar has a **Graph settings** toggle, a **Start radial ripple
animation** wand (hidden in local graphs), and **Restore default settings**
(which stops an animation, resets controls and color groups, rebuilds and
refits the graph).

### Filters

- **Search files…** — filter by text, `tag:` or `path:`. Tokens combine with AND.
  Supported query syntax: `tag:work` (and `#work` shorthand), `-tag:archive`,
  `path:Projects`, `-path:archive`, plain text matched against file stems, and
  `-text` to exclude.
- **Tags** (default off) — show tag nodes and tag edges.
- **Attachments** (default off) — show non-note file nodes.
- **Existing files only** (default on) — hide unresolved link targets when on.
- **Orphans** (default on) — show nodes with no links.
- **Local-only controls:** **Depth** (1–5 hops, default 1), **Forelinks**
  (default on), **Backlinks** (default on), **Neighbor links** (default off).
  A local graph follows the active note when it changes.

Folder nodes exist in the data model but are hidden by default and there is no
Folders toggle in the controls panel yet.

### Groups

Color groups color matching nodes in rule order; the first matching group wins.
Use **Add color group**, type a query in the rule field (for example
`tag:work  -path:archive`), pick a color, drag rules to reorder them, and remove
a rule with its remove button. Up to 255 groups are evaluated.

### Display

| Setting | Default | Range / behavior |
| :--- | :--- | :--- |
| **Arrows** | Off | Draw direction arrowheads on links. |
| **Overview landmarks** | Off | Emphasize hub nodes when zoomed out. |
| **Label halo** | On | Draw a halo behind labels for readability. |
| **Text fade threshold** | `0.0` | `-3.0` to `3.0`. |
| **Node size** | `1.0` | `0.1` to `5.0`. |
| **Link thickness** | `1.0` | `0.1` to `5.0`. |
| **Animate** | — | Hidden in local graphs; starts a radial ripple reveal. |

### Forces

- **Layout:** **Auto** (default), **Classic** or **Clustered**. Auto uses
  Classic up to 5,000 nodes and Clustered above 5,000; an explicit choice
  overrides Auto. Classic is the Barnes-Hut/quadtree force layout; Clustered
  uses multilevel communities with ForceAtlas2.
- **Center force:** `0`–`1`, default `0.52`.
- **Repel force:** `0`–`20`, default `10`.
- **Link force:** `0`–`1`, default `1`.
- **Link distance:** `30`–`500`, default `250`.

### Animations

- **Graph: Start graph radial ripple** (`graph:animate:radial`, or the wand)
  expands a wavefront from the focused note when it is in view, otherwise from
  the viewport center. The duration is 4–20 seconds depending on graph extent.
- **Graph: Start graph timelapse animation** (`graph:animate`) reveals notes in
  `min(creation time, modification time)` order, with a note's outgoing links
  following it.
- Both animations run as a reveal overlay over the current stable layout and
  camera; they never rebuild the layout. They are disabled in local graphs.

---

## Sessions, persistence and performance

- The Rust core owns filtered topology, color-group evaluation, community
  detection and the force simulation. Each open graph leaf has a session; a
  vault keeps up to 16 active sessions with least-recently-used eviction.
  Positions survive filter and color-group changes within a session, so the
  graph does not restart its layout when you toggle filters.
- There is no on-disk layout cache yet. A leaf's controls, color groups and
  camera are saved in workspace view state; when a session is closed or
  evicted, the layout is recomputed on the next open.
- Opening a graph starts at camera scale `1` centred on the layout center
  rather than fitting the whole vault on screen.
- Hidden graph leaves suspend repainting and defer vault refreshes until they
  are visible again. Link changes debounce a refresh; indexing completion
  triggers a refresh. WebGL context loss rebuilds renderer resources in place.
- Phase-1 release benchmarks measured the native session at
  **13.57–13.95 ms/step at 25k nodes** (~180k edges) and **0.94 ms/step at 1k
  nodes**, replacing the earlier ~140 ms/step GPU simulation. ADR-0148 remains
  `proposed` and its final verification archive is still pending; treat these
  as Phase-1 numbers rather than a completed final verification archive.
