# basalt-graph — Note Graph & Force Layout

The note-link graph domain. Represent the wiki-link/tag graph (`NoteGraph`),
intern strings (`StringArena`), and a Barnes-Hut force-directed physics
simulation (`ForceGraph` / `LayoutGraph`) that remaps the sparse graph to
flat `f32` position arrays for zero-copy rendering.

Depends on `basalt-types`, `hashbrown`, `serde`, and `smallvec`. Pure native
logic (no wasm on its own) — it is compiled to wasm through the `graph-wasm`
bridge. Backs the ≥25k-node perf gate (ADR-014); default Barnes-Hut `theta` is
`2.0` to meet that gate.

## Modules

| Module          | Provides                                                                   |
| --------------- | -------------------------------------------------------------------------- |
| `arena`         | `StringArena`, `NodeId` — string interner                                   |
| `graph`         | `NoteGraph` — forward/backlinks + tag tree; auto-prunes orphan tags         |
| `graph_layout`  | `ForceGraph`, `LayoutGraph`, `GraphParams` — Barnes-Hut physics             |

## Public API

- **`NoteGraph`** — `add_note` / `remove_note` / `get_forward_links` /
  `get_back_links`; owns graph edges and tag structure. Note metadata belongs
  to `basalt-vault`.
- **`StringArena`** — interns strings to `NodeId`s, reducing graph memory.
- **`LayoutGraph`** — the immutable structure the simulation runs over:
  `from_note_graph(&NoteGraph)` (or `new`) builds it; `ForceGraph::new` takes
  it. It has no public accessors of its own.
- **`ForceGraph`** — the mutable simulation: `step()`, `positions()`,
  `set_position`, `alpha()` / `reheat()`, `avg_speed()`, plus the
  `node_count` / `edges` accessors. Exposes flat `f32` `[x0,y0,...]`
  positions for zero-copy transfer to WebGL/wasm.

## Documentation

- ADR-014: [Graph View Architecture](../../docs/adr/spatial-views/014-graph-view-architecture.md)
