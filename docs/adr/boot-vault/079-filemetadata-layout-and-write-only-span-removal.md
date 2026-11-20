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
`apps/plugins/` (Rust and TS) found **no reader**:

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

**Format change.** B alters the struct shape, so on-disk `bincode` records no
longer line up with the struct. `VaultDb::DB_VERSION` is bumped 3 → 4
(`crates/basalt-vault/src/db.rs`) so the version gate rejects the old file and
recreates it — one-time reindex on next boot. A and C do not change the layout.

The bump is load-bearing, not belt-and-braces: `bincode::deserialize` runs with
`allow_trailing_bytes`, so a stale record does not necessarily fail — a note
with no body tag or wikilink decoded into `Ok(FileMetadata { tasks: [],
leaf_kind: None })`, i.e. silently dropped tasks and leaf classification rather
than a clean cache miss.

---

## Implementation Notes

Files touched: `crates/basalt-types/{src/metadata.rs, src/task.rs, src/lib.rs,
src/path_utils.rs, Cargo.toml}` (the `VaultPath::new` single-allocation rewrite
rode along), `crates/basalt-parser/{src/metadata.rs, src/metadata/{links.rs,
tags.rs, inline_fields.rs, tests.rs}, src/task_scan.rs,
src/task_scan/{signifiers.rs, tests.rs}, src/frontmatter/walk.rs, src/lib.rs,
src/utf16.rs, Cargo.toml}` (deleted `src/metadata/block_ids.rs`,
`src/metadata/headings_tags.rs`, `src/sections.rs`), and consumer adjustments in
`basalt-vault`, `basalt-graph`, `basalt-tables`, `basalt-task`, and
`crates/basalt-napi`.

Verified: `std::mem::size_of` measurements; bincode and JSON round-trips;
`cargo clippy --workspace -D warnings`; the full workspace test suite; `oxlint`;
`tsc --noEmit`.

The `DB_VERSION` bump is justified by a probe kept outside the repo in the agent
scratch workspace `/tmp/basalt` — `cache-format-probe/` reconstructs the
pre-change struct, serialises it with bincode, and deserialises those bytes with
the post-change struct. Run `cd /tmp/basalt/cache-format-probe && cargo run
--release`. It demonstrates the silent-mis-decode case described under
*Format change* above, and `size-report/` reproduces every size in the
consequences table. See `/tmp/basalt/README.md` for the full index.

Design notes for a future reader:

- `sections.rs` / `extract_sections` had no caller. If a sectioned search index
  is ever wanted, reintroduce it scanning headings directly rather than
  re-deriving them through `FileMetadata`.
- `CompactString` does **not** shrink `LeafKind` (24 B today; `Arc<str>` is a fat
  16-byte pointer and buys nothing).
- The scanner tag charset now delegates to `basalt_types::task::is_tag_name_byte`
  (the `basalt-task` predicate), so `#a/b` is `a/b` in prose as well as on task
  lines. Before the follow-up below, the body scanner had its own charset that
  dropped `/`.

---

## Follow-up fixes (same commit)

A four-way review of this change surfaced behaviour bugs in the same scan path.
They are fixed here because they are the same loop:

- **Fenced code blocks were scanned as note text** — a `- [ ] from docs` line
  inside a snippet became a real task, `[[Fake]]` became a backlink. The body
  scan now skips fence ranges (`fence_ranges`). Single-line code spans are still
  scanned (noted in code).
- **Links in task lines were dropped** — `- [ ] Ping [[Alice]]` produced no
  backlink. `scan_task_line` now resumes at the description.
- **Links and tags in headings were dropped** — `# See [[Note]]` lost its edge.
  The heading special case is gone; tags are not produced from a `#` run
  followed by a space anyway, so the line is scanned normally.
- **`\![[x]]` was indexed as an embed** — an odd number of preceding backslashes
  now means the `!` is escaped and the target is a plain link.
- **`TextDocument` was dead code** and the only user of the `ropey` dependency;
  both are gone, and the `utf16` module is now private.

## Amendment (ADR-107, 2026-11-16)

Change tracking adds no `FileMetadata` fields: the journal and revisions live on
`Vault`/the session, so the 80-byte per-note budget is unchanged.
