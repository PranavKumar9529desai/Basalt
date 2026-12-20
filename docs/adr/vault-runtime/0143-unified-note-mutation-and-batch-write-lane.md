# ADR-0143: Unified Note Mutation and Batch Write Lane

- Status: accepted
- Cost claims: yes
- Verification archive: docs/benchmarks/2026-12-20-adr-0143-25k/
- Spec: issue #542 (slices #543–#553)

## Context

Bulk editing in Basalt ran through fragmented, duplicated write paths. Editing several
properties or task lines of one note re-parsed the whole note once per edit. Bulk
mutations bypassed per-path write locks, left the session body cache stale and skipped
the `body revision` bump. Multi-file writes paid one `VaultDb` transaction, one search
write lock with redundant metadata parsing, and one recovery transaction per file.
After a bulk property edit every cached `base query session` in the process was wiped,
and one edited task note rebuilt every Tasks row of a 25,000-note vault.

The costs were structural: three parallel mutation implementations (Bases frontmatter,
inline fields, task grammar), a commit tail re-sequenced by hand in each command module,
and global invalidation standing in for a per-path delta.

## Decision

### 1. One pure-Rust `note mutator` (`basalt-mutate`)

`NoteMutationBatch` scans a note's text once into a logical overlay: frontmatter entries
(synthesizing a virtual block when absent, preserving BOM and CRLF), inline-field spans,
and parsed task lines. Mutations apply in request order against the overlay, so
dependent edits compose; each records a typed outcome and undo payload. Task-row
`expected_line` guards compare against the pre-batch snapshot, so several edits from one
UI snapshot do not self-invalidate. `finish()` materializes the final text in one sorted
byte-patch pass. The crate depends only on `basalt-types`, `basalt-parser` and
`basalt-task` — no filesystem, database or search code. `basalt-bases` keeps its public
mutator names as thin re-exports over this engine; no parallel mutator logic remains.

### 2. One multi-file `write lane` (`WriteState::commit_batch`)

`WriteState::commit` and `commit_batch` share one commit tail. A batch is an
all-or-nothing in-place content transaction:

1. Canonicalize and sort targets, acquire every per-path lock in that global order for
   the whole transaction (deadlock freedom), reject duplicate paths.
2. Read each file once, run its CAS check (`ExpectedRev`) and the caller's `prepare`
   closure on those same bytes before any disk write.
3. Re-verify the session generation, register self-write markers (including missing
   parent folders), write atomically; on an I/O failure restore every written file to
   its pre-batch bytes and roll back the remaining markers, touching no derived state.
4. Commit derived state in batched passes: one `vault index` write lock, one `VaultDb`
   transaction carrying `file stamp`s, one search write lock reusing the freshly parsed
   tags plus one flush check, one `WorkspaceDb` recovery transaction, mandatory body
   cache refresh/invalidation, and one `body revision` bump.

The lane is content-only. Rename, move and delete stay structural operations and
compose the lane for their wikilink/embed rewrite phase. Every former bypassing writer
(Bases bulk mutation, tag rename and undo, moved-asset embeds, note/folder rename
rewrites, non-Markdown restore, file duplication, the plugin vault port) commits
through it; the legacy per-note tails and global Base invalidation are deleted.

### 3. Session-owned `base query session` cache with a lazy O(K) delta

The `base query session` LRU lives on `VaultSession` (matching the glossary), not in a
process-wide static. `WriteState` only queues changed vault-relative paths; no Base
query work happens during a write. On its next window request a session applies the
queued per-path deltas, so inactive sessions cost 0 ms. `basalt-tables` exposes a
per-path task-row collector, so a Tasks-source delta rebuilds only the edited note's
rows instead of scanning the vault.

## Verification (25k notes, release)

Four falsification probes, committed under
[`docs/benchmarks/2026-12-20-adr-0143-25k/`](../../benchmarks/2026-12-20-adr-0143-25k/README.md)
with their verbatim output and the exact reproduction command:

| Probe | Suspected cost | Baseline | Probe | Result |
| --- | --- | --- | --- | --- |
| 1 | Re-parse per edit | 100 sequential `mutate_row_property_request` calls on one note (p50 4.128 ms, p95 4.663 ms) | one `NoteMutationBatch` with 100 edits (p50 0.108 ms, p95 0.129 ms) | **38.25x faster** (p50) |
| 2 | Per-file commit tail | 200 single-file `WriteState::commit` calls (p50 22.947 ms, p95 25.007 ms) | one `WriteState::commit_batch` over 200 files (p50 6.577 ms, p95 8.026 ms) | **3.49x faster** (p50) |
| 3 | Full-vault task scan | `BaseQuerySession::new` over 25k notes (p50 493.901 ms, p95 507.029 ms) | one-note `apply_file_delta` (p50 1.444 ms, p95 1.596 ms) | **342.09x faster** (p50) |
| 4 | Structural drift | — | 64-byte `FileMetadata` (≤ 80-byte cap), 0 new external crates vs `bd33e20a1`, 0 bypassed content-write tails | **Pass** |

## Consequences

- One mutation implementation and one commit tail: a new write surface composes the
  lane instead of copying its ordering rules.
- Bulk edits hold all per-path locks for one transaction; a long batch delays other
  writers to the same files, which is the intended all-or-nothing trade.
- The `note mutator` is dependency-light, so Kanban, Calendar and future form
  write-backs can adopt it without the Bases query engine or host I/O crates.
- `FileMetadata` keeps its 80-byte layout (no persisted spans), and no external crate
  was added for the lane or the mutator.
