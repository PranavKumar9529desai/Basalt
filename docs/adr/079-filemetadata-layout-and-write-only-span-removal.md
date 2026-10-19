# ADR-079: `FileMetadata` Layout — Write-Only Span Removal, Boxed Frontmatter, Compact Containers

- **Status:** Implemented (2026-10-19)
- **Deciders:** Basalt Core
- **Consulted:** `basalt-types`, `basalt-parser`, `basalt-vault`, `basalt-graph`, `basalt-tables`
- **Supersedes:** —

---

## Context and Problem Statement

`FileMetadata` is the per-note summary produced by the indexing pass and held
**in memory for every note in the vault simultaneously** — the graph cache
(`basalt-graph::NoteGraph::metadata_cache`), backlink resolution, the DQL
engine, and search all read it. It is also serialised with `bincode` into the
redb note cache and reloaded at warm boot (`VaultCache::populate_vault`).

A measured audit (`std::mem::size_of` against the real crate) found the empty
struct at **360 bytes**, with three distinct sources of waste:

### 1. Five write-only UI-span fields
`FileMetadata` carried `tag_locations`, `link_locations`, `embed_locations`,
`headings`, and `block_ids` — UTF-16 code-unit spans for CodeMirror
decoration. A grep + LSP `references` audit across `crates/`, `apps/`,
`plugins/` (Rust and TS) found **no reader**:

| field | readers |
|---|---|
| `tag_locations` / `link_locations` / `embed_locations` / `block_ids` | **none** — write-only |
| `headings` | only `basalt-parser::sections::extract_sections`, which itself had **no production caller** (LSP `references`: two unit tests + one `pub use` re-export + the definition) |

The editor does not consume them: tag and wiki-link highlighting are
client-side CodeMirror/Lezer (`packages/editor/src/syntax/tags.ts`,
`wiki-links.ts`), and no IPC command serialises `FileMetadata` to the frontend.
The data was computed during indexing, cached, written to redb, and read back
at boot — for nothing.

### 2. A 72-byte inline YAML value
`frontmatter: Option<serde_yaml_ng::Value>` measured **72 B** — larger than three
`Vec` headers combined, in a struct where most notes carry no frontmatter.

### 3. `Vec`/`String` headers on six list fields
Each `Vec` header is 24 B even when empty; each `String` heap-allocates even for
a 4-byte tag.

---

## Decision

Three independent changes, applied together:

### A. Box the frontmatter
`frontmatter: Option<Box<serde_yaml_ng::Value>>` — 72 B → 8 B. `Box` is
transparent in both `bincode` and JSON, so the on-disk cache format is unchanged.

### B. Delete the five write-only span fields
Removed from `FileMetadata`, together with everything that produced them:

- The parser's `block_ids.rs` (its only purpose was the deleted field) and the
  `^`-token dispatch arm.
- The location pushes in `links.rs` / `headings_tags.rs` — which let the
  metadata scanner's **ASCII/Unicode tier split collapse into a single loop**.
  That split existed solely to translate byte offsets into UTF-16 spans
  (`SpanCursor`); with spans gone, the tag charset (which already accepts
  non-ASCII bytes) covers both tiers with no cursor bookkeeping.
- The dead `sections.rs` module and its `pub use` (CONVENTIONS §1.6 rule 3:
  no unwired exports).
- `TaskData::span_start` / `span_end`, which had the same profile: constructed
  everywhere, read nowhere outside test fixtures. Removing them let the task
  scanner drop its own Unicode tier and `SpanCursor` parameter.

### C. Compact containers
`Vec<T>` → `thin_vec::ThinVec<T>` (8-byte header) and `String` →
`compact_str::CompactString` (≤24-byte strings inline, no heap) on the six list
fields. Both serialise **byte-identically** to `Vec`/`String` in bincode 1.3 —
verified by comparing serialised bytes — so the cache format is again unchanged.

---

## Consequences

| stage | bytes/note | × 25k notes |
|---|---|---|
| before | 360 | ~9.0 MB |
| + A (box frontmatter) | 296 | ~7.4 MB |
| + B (delete spans) | 176 | ~4.4 MB |
| + C (compact containers) | **80** | **~2.0 MB** |

`TaskData` measured 184 → **160 B**.

Beyond RAM: deleting the write-only fields removes their heap allocations during
indexing, their bincode bytes on every persist, and their deserialisation at
warm boot; and the metadata scanner is now one loop instead of two near-identical
dispatchers, with no per-token UTF-16 cursor work.

**Format change.** B alters the struct shape, so the local redb cache is
invalidated once (one-time reindex on next boot). A and C do not.

---

## Implementation Notes

Files touched: `crates/basalt-types/{src/metadata.rs, src/task.rs, src/lib.rs,
Cargo.toml}`, `crates/basalt-parser/{src/metadata.rs, src/metadata/{links.rs,
headings_tags.rs, inline_fields.rs, tests.rs}, src/task_scan.rs,
src/task_scan/{signifiers.rs, tests.rs}, src/frontmatter/walk.rs, src/lib.rs}`
(deleted `src/metadata/block_ids.rs`, `src/sections.rs`), and consumer
adjustments in `basalt-vault`, `basalt-graph`, `basalt-tables`, `basalt-task`,
and `apps/tauri/src-tauri`.

Verified: `std::mem::size_of` measurements; bincode and JSON round-trips;
`cargo clippy --workspace -D warnings`; the full workspace test suite; `oxlint`;
`tsc --noEmit`.

Design notes for a future reader:

- `sections.rs` / `extract_sections` had no caller. If a sectioned search index
  is ever wanted, reintroduce it scanning headings directly rather than
  re-deriving them through `FileMetadata`.
- `CompactString` does **not** shrink `LeafKind` (24 B today; `Arc<str>` is a fat
  16-byte pointer and buys nothing). See the audit notes in
  `docs/basalt-types-optimization.md`.
- The tag charset in the scanner still excludes `/`, so `#a/b` is captured as
  `a` — this predates this ADR and is unchanged.
