# `basalt-types` Memory Optimisation — `FileMetadata`

Status: **implemented** — see [ADR-079](./adr/079-filemetadata-layout-and-write-only-span-removal.md).
`FileMetadata` measured **360 → 80 B** (boxed frontmatter + deleted write-only
spans + `ThinVec`/`CompactString`).
Scope: `crates/basalt-types/src/metadata.rs` (`FileMetadata`) and its consumers
Grounding: every size below is **measured** by compiling probes against the real
crate; every reader/writer claim is verified against the tree (file:line inline).

Measured baselines (`size_of`, x86-64):

| type | bytes |
|---|---|
| `FileMetadata` (empty) | **360** |
| `Option<serde_yaml_ng::Value>` | **72** |
| `Option<LeafKind>` / `LeafKind` | 24 |
| `TaskData` | 184 |
| `Span` | 16 |
| `Vec<T>` / `String` | 24 / 24 |
| `ThinVec<T>` / `CompactString` | 8 / 24 |

> Note: an earlier draft quoted 336 B for `FileMetadata`. The measured value is
> **360 B** — the difference is `Option<serde_yaml_ng::Value>` being 72 B.

---

## 1. What we need to do

Two workstreams. They are independent and stack. Do **A**, then **B**.

**Workstream A — right-size `FileMetadata`** (the struct itself).
1. Delete the duplicate name lists `tags`, `links`, `embeds`; derive them from
   the `*_locations` fields via accessors (§3).
2. Swap `Vec<T>` → `ThinVec<T>` and `String` → `CompactString` on what remains.
3. Box the frontmatter: `Option<serde_yaml_ng::Value>` → `Option<Box<Value>>`
   (72 B → 8 B; the single largest field).

**Workstream B — stop caching UI spans in the graph** (the second point).
4. Delete the five editor-span fields — `headings`, `tag_locations`,
   `link_locations`, `embed_locations`, `block_ids` — from `FileMetadata`,
   because **nothing reads them** (§4).

**Order:** B's deletions are pure removal and should land first or alongside A's
deletions; container swaps (A2) go last so fewer fields remain to retype.

**Non-goals:** do not touch `TaskData` or the parse pipeline's output content.

---

## 2. Current state

`FileMetadata` is the per-note summary built during indexing and held in memory
for **every note in the vault simultaneously** — search, backlinks, graph, and
the DQL engine all read it. It is also serialised to redb and reloaded at warm
boot (`crates/basalt-vault/src/db.rs:213`, `populate_vault`).

```rust
pub struct FileMetadata {
    pub frontmatter: Option<serde_yaml_ng::Value>,   // 72 B
    pub tags:            Vec<String>,                // ┐
    pub links:           Vec<String>,                // │ duplicate name lists
    pub embeds:          Vec<String>,                // ┘
    pub aliases:         Vec<String>,
    pub inline_fields:   Vec<(String, String)>,
    pub tag_locations:   Vec<(String, Span)>,        // ┐
    pub link_locations:  Vec<(String, Span)>,        // │ editor UI spans
    pub embed_locations: Vec<(String, Span)>,        // │ (never read — §4)
    pub headings:        Vec<(u8, String, Span)>,    // │
    pub block_ids:       Vec<(String, Span)>,        // ┘
    pub tasks:           Vec<TaskData>,
    pub leaf_kind:       Option<LeafKind>,
}
```

Two costs:

- **Field-count cost.** Each `Vec` header is 24 B even when empty. 11 fields ×
  24 B = 264 B, always present. With `frontmatter` (72 B) and `leaf_kind`
  (24 B) that is the measured **360 B** per note.
- **Duplication.** `tags`/`links`/`embeds` store the same string as the first
  element of the matching `*_locations` entry — allocated twice
  (`crates/basalt-parser/src/metadata/links.rs:48-52`).

---

## 3. Workstream A — right-size `FileMetadata`

### A1. Delete the duplicate name lists

The location list is the source of truth; the plain list is a copy.

| field | relation to location list | accessor |
|---|---|---|
| `embeds` | 1:1, same order, **no dedup** | exact copy |
| `tags` | stored **deduped + sorted** (`metadata.rs:244-245`) | must dedup |
| `links` | stored **deduped + sorted** (`metadata.rs:242-243`) | must dedup |

```rust
fn embeds(&self) -> impl Iterator<Item = &str> {
    self.embed_locations.iter().map(|(s, _)| s.as_str())
}
```

**Where the dedup lives (prerequisite):** either sort `*_locations` by name at
extract time and adjacent-unique in the accessor (O(n), no alloc, but reorders
locations), or build a seen-set per call (preserves order, allocates). Confirm
no consumer needs document-ordered `*_locations` and none binary-searches
`tags`/`links` before choosing.

**Readers to update** (verified):

- `crates/basalt-graph/src/graph.rs:61,71,81`
- `crates/basalt-vault/src/vault.rs:53-54,132,143`
- `crates/basalt-vault/src/db.rs:306-314,442`
- `crates/basalt-vault/src/indexer.rs:144`
- `crates/basalt-vault/src/snapshot.rs:110,141`
- `crates/basalt-search/src/search_state.rs:140,144`

### A2. `ThinVec` + `CompactString`

| | field size | empty | short string |
|---|---|---|---|
| `Vec<T>` | 24 B | 24 B, no alloc | — |
| `ThinVec<T>` | 8 B | 8 B, null ptr | — |
| `String` | 24 B + heap | — | always allocates |
| `CompactString` | 24 B | — | ≤ 24 B inline, no heap |

Not `SmallVec`: inlining elements into 11 fields balloons the struct past 600 B
and every `FileMetadata` drags that across cache lines.

### A3. Box the frontmatter

`Option<serde_yaml_ng::Value>` measures **72 B** — larger than three `Vec`s, and
the biggest single field. `Option<Box<Value>>` is **8 B**. Frontmatter is absent
on most notes and read only by the property/DQL paths, so one indirection on a
cold path is a good trade: **−64 B per note (~1.6 MB / 25k)**.

**Done.** `FileMetadata` measured **360 → 296 B**. `Box` is transparent in
bincode 1.3 and JSON, so the redb cache is unaffected (the earlier baseline
figure of 336 B was wrong; there is nothing to reindex). Verified: bincode and
JSON round-trips, `cargo clippy -D warnings`, and the full workspace test suite.

---

## 4. Workstream B — stop holding UI spans in the graph

### B1. What the graph actually reads

`NoteGraph` caches the **full** `FileMetadata` per note
(`crates/basalt-graph/src/graph.rs:32`):

```rust
metadata_cache: HashMap<NodeId, FileMetadata>,
```

Populated from a scan and, at warm boot, from disk
(`crates/basalt-vault/src/db.rs:213` deserialises every note's full struct).

The graph engine itself reads only **`links`, `embeds`, `tags`**
(`graph.rs:61/71/81`). The wider shared cache is also read for `aliases`
(backlink resolver, `crates/basalt-vault/src/links.rs:72,113,171,189`),
`leaf_kind`, `tasks`, and `inline_fields` (DQL).

### B2. The five span fields have no readers

Verified by grep across `crates/`, `apps/`, `plugins/` (Rust + TS) and by LSP
`references`:

| field | readers |
|---|---|
| `tag_locations` | **none** — write-only |
| `link_locations` | **none** — write-only |
| `embed_locations` | **none** — write-only |
| `block_ids` | **none** — write-only |
| `headings` | only `sections.rs:39`, off a **fresh** parse, never the cache |

And `extract_sections` (the only `headings` consumer) has **no production
caller** — LSP `references` returns 4 hits: two unit tests, one `pub use`
re-export (`lib.rs:10`), and the definition. So `headings` is effectively dead
too.

The editor does **not** need these: tag and wiki-link highlighting are
client-side CodeMirror/Lezer (`packages/editor/src/syntax/tags.ts`,
`wiki-links.ts`), and no IPC command serialises `FileMetadata` to the frontend
(no TS type for it exists).

### B3. What to do

Delete the five fields from `FileMetadata`, plus the parser code that fills
them (`links.rs:48-52,94-98`, `headings_tags.rs:35,67-68,117,152-158`,
`block_ids.rs:28,70`, `metadata.rs:105,181`). Do **not** introduce an
`EditorSpans` struct — there is no consumer. Reintroduce an on-demand parse only
if the editor ever needs spans.

- Keep the cache/persist struct to what is read: `tags`, `links`, `embeds`,
  `aliases`, `inline_fields`, `tasks`, `leaf_kind`, `frontmatter`.
- If `headings` is ever needed for an outline, scan headings directly in
  `extract_sections` instead of going through `FileMetadata`.

---

## 5. What we gain (measured struct sizes)

| stage | vector fields | struct bytes | × 25k notes |
|---|---|---|---|
| today | 11 | 360 | ~9.0 MB |
| + A1 (delete duplicate names) | 8 | 288 | ~7.2 MB |
| + B3 (delete spans) | 3 | 168 | ~4.2 MB |
| + A2 (`ThinVec`) | 3 | 120 | ~3.0 MB |
| + A3 (box frontmatter) | 3 | **56** | **~1.4 MB** |

> **Measured final:** `FileMetadata` = **80 B** (`size_of`, after A3 + B3 + A2).
> The table above is the arithmetic model; A1 was **superseded by B3** — the
> location lists A1 derives from are themselves deleted by B3, so the plain
> `tags`/`links`/`embeds` lists are the ones kept and no accessor is needed.

Honest magnitude: the raw RAM reclaim matters less than the **allocation and
cache-locality** effect — deleting write-only fields removes their heap
allocations during indexing and their bincode bytes on every persist, and warm
boot deserialises a smaller blob. It is a throughput/latency win, not a
"save gigabytes" win.

Wire compatibility (measured with bincode 1.3.3): `Vec<String>` and
`ThinVec<CompactString>` serialise **byte-identically** — but deleting fields
(A1/B3/A3) changes the shape and forces a one-time local reindex, which is fine
(dev, no users — let the design pick the format).

---

## 6. Risks, prerequisites, verification

- **Semantics.** `tags()`/`links()` must reproduce the dedup+sort output
  exactly, or graph/backlink/search results shift. This is the one real risk in
  A1.
- **Editor dependency.** Before B3, confirm nothing in the frontend reads spans
  — checked, none do, but re-verify if the editor changes.
- **API surface.** `ThinVec`/`CompactString` have narrower APIs; `CompactString`
  derefs to `str`, so read-only consumers are fine; `Vec<String>`-typed
  signatures need adapting.
- **Dependencies.** `thin-vec` and `compact_str` are not in `Cargo.lock` yet —
  two small additions.

**Verification when implemented:** `cargo test --workspace` + `clippy -D
warnings`; a serialisation round-trip (write new-layout metadata, read back,
assert equality); smoke-index a real vault and diff backlinks/graph/search
output against before; recheck the 25k fixture for peak RSS and indexing time.
