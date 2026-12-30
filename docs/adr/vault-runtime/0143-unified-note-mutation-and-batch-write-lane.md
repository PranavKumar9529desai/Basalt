# ADR-0143: Unified Note Mutation and Batch Write Lane

> **Amended by [ADR-0152](../cache-storage/0152-workspacedb-persistence-authority.md):**
> the write lane adds `commit_delete` and `commit_rename`; every first-party
> and plugin note mutation routes through it, and raw filesystem note mutations
> are banned outside the lane/choke modules. Existing lane invariants stand.

- Status: accepted
- Cost claims: yes
- Verification archive: docs/benchmarks/2026-12-20-adr-0143-25k/
- Spec: issue #542 (slices #543–#553)

Evidence tags follow [review-standards.md](../../conventions/review-standards.md)
Rule 2: `[measured]` points at the archived probe bytes, `[derived]` follows
from a measurement or from a named source (implementation, lock order,
pre-#542 tree), and `[hypothesis]` is a projection that has not been measured.

## Context

Bulk editing in Basalt ran through fragmented, duplicated write paths
[derived: pre-#542 tree at `bd33e20a1`]. Editing several properties or task
lines of one note re-parsed the whole note once per edit [measured: probe 1
baseline, 4.246–12.461 ms p50 / 5.112–29.150 ms p95 for 100 edits]. Bulk
mutations bypassed per-path write locks, left the session body cache stale and
skipped the `body revision` bump [derived: the pre-#542 commit tails that
ADR-0143 §2 replaces]. Multi-file writes paid one `VaultDb` transaction, one
search write lock with redundant metadata parsing, and one recovery transaction
per file [measured: probe 2 baseline, 33.134–180.124 ms p50 / 39.501–253.942 ms
p95 for 200 files]. After a bulk property edit every cached `base query
session` in the process was wiped [derived: the global invalidation deleted by
this ADR], and one edited task note rebuilt every Tasks row of a 25,000-note
vault [measured: probe 3 baseline, 691.500–3381.560 ms p50 / 726.436–5269.968 ms
p95 per full rebuild].

The costs were structural: three parallel mutation implementations (Bases
frontmatter, inline fields, task grammar), a commit tail re-sequenced by hand in
each command module, and global invalidation standing in for a per-path delta
[derived: the measured baselines above plus the pre-#542 module inventory].

## Decision

### 1. One pure-Rust `note mutator` (`basalt-mutate`)

`NoteMutationBatch` scans a note's text once into a logical overlay: frontmatter
entries (synthesizing a virtual block when absent, preserving BOM and CRLF),
inline-field spans, and parsed task lines [derived: `crates/basalt-mutate`,
exercised by probe 1]. Mutations apply in request order against the overlay, so
dependent edits compose [derived: `batch.rs` and its unit tests]; each records
a typed outcome and undo payload [derived: `batch.rs`]. Task-row `expected_line`
guards compare against the pre-batch snapshot, so several edits from one UI
snapshot do not self-invalidate [derived: the guard implementation and its
tests]. `finish()` materializes the final text in one sorted byte-patch pass
[derived: `batch.rs`; probe 1 measures the result at 0.134–0.373 ms p50 vs
4.246–12.461 ms]. The crate depends only on `basalt-types`, `basalt-parser` and
`basalt-task` — no filesystem, database or search code [derived: `Cargo.toml`;
probe 4 finds 0 new external crates]. `basalt-bases` and `basalt-napi` consume
the mutator directly from `basalt-mutate`; no parallel mutator logic or
re-export shim remains [derived: `basalt-napi/src/commands/bases/write.rs`,
`basalt-bases/src/lib.rs`].

### 2. One multi-file `write lane` (`WriteState::commit_batch`)

`WriteState::commit` and `commit_batch` share one commit tail [derived:
`core/write_lane.rs`]. A batch is an all-or-nothing in-place content
transaction [derived: `core/write_lane.rs`, measured end-to-end by probe 2]:

1. Canonicalize and sort targets, acquire every per-path lock in that global
   order for the whole transaction (deadlock freedom), reject duplicate paths
   [derived: one global lock order, no reverse acquisition].
2. Read each file once, run its CAS check (`ExpectedRev`) and the caller's
   `prepare` closure on those same bytes before any disk write [derived:
   `core/write_lane.rs`].
3. Re-verify the session generation, register self-write markers (including
   missing parent folders), write atomically; on an I/O failure restore every
   written file to its pre-batch bytes and roll back the remaining markers,
   touching no derived state [derived: `core/write_lane.rs` and its unit tests].
4. Commit derived state in batched passes: one `vault index` write lock, one
   `VaultDb` transaction carrying `file stamp`s, one search write lock reusing
   the freshly parsed tags plus one flush check, one `WorkspaceDb` recovery
   transaction, mandatory body cache refresh/invalidation, and one `body
   revision` bump [derived: `core/write_lane.rs`; probe 2's post-run assertions
   check recovery, vault index and search freshness].

The lane is content-only [derived: command surface]. Rename, move and delete
stay structural operations and compose the lane for their wikilink/embed
rewrite phase [derived: command inventory]. Every former bypassing writer
(Bases bulk mutation, tag rename and undo, moved-asset embeds, note/folder
rename rewrites, non-Markdown restore, file duplication, the plugin vault port)
commits through it; the legacy per-note tails and global Base invalidation are
deleted [measured: probe 4 finds 0 bypassed content-write tails; derived: the
command inventory].

### 3. Session-owned `base query session` cache with a lazy O(K) delta

The `base query session` LRU lives on `VaultSession` (matching the glossary),
not in a process-wide static [derived: `core/session.rs`]. `WriteState` only
queues changed vault-relative paths; no Base query work happens during a write
[derived: `core/write_lane.rs`]. On its next window request a session applies
the queued per-path deltas, so inactive sessions cost 0 ms [derived: deltas are
applied lazily on request; no work is scheduled at write time]. `basalt-tables`
exposes a per-path task-row collector, so a Tasks-source delta rebuilds only the
edited note's rows instead of scanning the vault [measured: probe 3,
1.725–1.949 ms p50 vs 691.500–3381.560 ms; the probe asserts the delta rebuilt
at most 3 rows].

## Verification (25k notes, release)

Four falsification probes, **two runs per side**, committed under
[`docs/benchmarks/2026-12-20-adr-0143-25k/`](../../benchmarks/2026-12-20-adr-0143-25k/README.md)
with their verbatim output, SHA-256 byte hashes and the exact reproduction
command. Every number is a min–max range across `run-1.txt` and `run-2.txt`.
Headline: **result: improvement**, **gate verdict: unchanged** (no gate,
threshold, phase, sampling rule or assertion was edited).

| Probe | Suspected cost | Baseline p50 / p95 (ms) | Probe p50 / p95 (ms) | Result |
| --- | --- | --- | --- | --- |
| 1 | Re-parse per edit | 4.246–12.461 / 5.112–29.150 | 0.134–0.373 / 0.208–0.879 | improved, 31.79–33.40x p50 |
| 2 | Per-file commit tail | 33.134–180.124 / 39.501–253.942 | 9.322–39.516 / 10.338–58.945 | improved paired (3.55–4.56x p50); absolute ranges mixed |
| 3 | Full-vault task scan | 691.500–3381.560 / 726.436–5269.968 | 1.725–1.949 / 2.260–3.072 | improved, 400.95–1735.07x p50 |
| 4 | Structural drift | — | 64-byte `FileMetadata` (≤ 80-byte cap), 0 new external crates vs `bd33e20a1`, 0 bypassed content-write tails | Pass in both runs |

Probe 2's unpaired absolute ranges overlap across runs (`run-1.txt` suite
duration 33.61 s vs `run-2.txt` 7.91 s [measured]; run-to-run variance is
unattributed without a reverted-side A/B comparison [hypothesis]), while its
paired p50 ratio is `improved` in both runs (3.55x and 4.56x [measured]). No
metric is `worsened` [measured].

## Consequences

- One mutation implementation and one commit tail: a new write surface composes
  the lane instead of copying its ordering rules [derived: Decision §1–§2].
- Bulk edits hold all per-path locks for one transaction; a long batch delays
  other writers to the same files, which is the intended all-or-nothing trade
  [derived: the lock scope in Decision §2; the delay magnitude is a hypothesis].
- The `note mutator` is dependency-light, so Kanban, Calendar and future form
  write-backs can adopt it without the Bases query engine or host I/O crates
  [hypothesis: no such adoption is implemented or measured yet].
- `FileMetadata` keeps its 80-byte layout (no persisted spans), and no external
  crate was added for the lane or the mutator [measured: probe 4 in both runs].
