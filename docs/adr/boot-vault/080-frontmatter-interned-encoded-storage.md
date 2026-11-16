# ADR-080: Frontmatter Storage — Interned, Encoded Properties Instead of a Resident YAML DOM

- **Status:** Partially Implemented — storage, persistence, projected decoding,
  and DQL filtering are in place; fixture parity, memory, and crash-window
  checks remain.
- **Deciders:** Basalt Core
- **Consulted:** `basalt-types`, `basalt-parser`, `basalt-vault`, `basalt-graph`, `basalt-tables`, `apps/desktop`
- **Extends:** ADR-079 (which shrank the `FileMetadata` struct; this addresses the heap behind one of its fields)
- **Supersedes:** —

---

## Context and Problem Statement

Before this storage change, `FileMetadata` was held in the `Vault`'s in-memory
metadata map for every note simultaneously. The graph stores relationships,
not metadata. ADR-079 reduced the struct to 80 B/note, but one field still
owned a heap tree far larger than the struct:

```rust
#[serde(default, with = "frontmatter_serde")]
pub frontmatter: Option<Box<serde_yaml_ng::Value>>,   // 8 B inline …
```

Measured on the 25k fixture vault (`/home/pranav/Documents/temp_vault_1`:
25,019 `.md` files, 21,865 with frontmatter, 189 MB) with a counting global
allocator — real allocated bytes, not modelled. Method: heap delta around
`extract_metadata` per note.

| measure | total | per note |
|---|---|---|
| `FileMetadata` heap, all notes | 69.2 MB | 2901 B |
| ↳ of which the raw YAML DOM | **55.5 MB** | 2663 B |
| `FileMetadata` structs (80 B × 25,019) | 1.9 MB | 80 B |

**The DOM is ~30× the structs, and 80% of the entire per-note index.**

### Why a YAML DOM is structurally the wrong shape here

- `size_of::<serde_yaml_ng::Value>()` is **72 B**. A general DOM node costs more
  than a `String` *and* a `Vec` header combined.
- A YAML mapping is an `IndexMap`; its bucket is two `Value`s plus a cached
  hash ≈ **152 B per key**, before any string bytes.
- Every key and every value is its **own heap allocation** with allocator
  overhead.

The cost therefore scales linearly with note count and never benefits from the
massive repetition frontmatter actually has. On the fixture vault, 21,865 notes
contain **15 distinct keys** and **2,803 distinct values** — roughly 175k stored
values for 2.8k distinct ones.

### Nothing needs the DOM

Exactly two consumers read `FileMetadata::frontmatter`, and **both immediately
flatten it to a list of pairs**:

| consumer | what it builds |
|---|---|
| `basalt-tables/src/page_row.rs:193` (`extract_projected_frontmatter`) | `Vec<(String, TypedValue)>` |
| `crates/basalt-napi/src/core/plugins/ports/metadata.rs:43` (`yaml_to_typed_pairs`) | `Vec<(String, String)>` |

The parser walks the tree once during extraction (tags/links/aliases) and never
looks again. Projection is a filter + key rename over the top-level mapping. No
consumer depends on mapping order, YAML anchors, or YAML tags. Sequences do
matter — they become `TypedValue::List`, which the blob preserves (round-trip
verified in §Consequences).

This is the same profile as the write-only spans deleted in ADR-079 — except
this one costs ~30× more.

---

## Decision

**Replace the resident YAML DOM with a vault-scoped interned dictionary plus a
per-note encoded blob.**

### 1. The pool (vault-scoped, append-only)

A single dictionary for the whole vault, same shape as the existing
`StringArena` (`basalt-graph/src/arena.rs:36`) but a separate instance (arena
ids are graph node ids):

```rust
struct FrontmatterPool {
    values: Vec<String>,                 // id -> string, append-only
    ids: HashMap<Box<str>, u32>,         // string -> id (rebuilt on load)
}
```

**Discovered, never declared.** There is no schema and no whitelist. Any key a
user writes in frontmatter is interned on first sight, so custom properties are
not a special case. Everything downstream — DQL filters, sorting, the
properties panel — treats them identically.

### 2. The blob (per note)

```text
blob := [count u32] ( [key_id u32] [tag u8] [payload] )*
tag  := 0 Null · 1 Text · 2 Number · 3 Date · 4 DateTime
        5 Checkbox · 6 Link · 7 List
payload := u32 pool_id        (Text/Date/DateTime)
         | 8 B f64            (Number)
         | 1 B                 (Checkbox)
         | u32 u32             (Link: name id, path id)
         | [count u32] (value)* (List, recursive)
```

`u32` for both key ids and pool ids. `u16` keys would save ~0.35 MB across 25k
notes and cap the vault at 65,535 distinct property names — a silent-corruption
class of bug for no meaningful gain.

The blob lives where `frontmatter` lives today, so the cache layout and the
one-struct-per-note access pattern are unchanged.

### 3. Write path — one ingestion point

The ingestion path adds the pool at the `Vault` boundary:

```
core::write_choke.rs          self-write marker -> disk write -> rollback on failure
        └─► Vault::add_note (vault.rs)
              ├─► encode/intern frontmatter and store metadata -> RAM
              ├─► NoteGraph::add_note(id, &meta, arena) -> graph edges
              └─► VaultDb::upsert_note -> apply_batch_changes -> disk, 1 txn
```

`Vault` owns both the metadata map and `FrontmatterPool`. The graph only needs
metadata fields used to build graph relationships; it does not receive or
thread the pool. Encoding happens before persistence; the transaction writes
the blob rows and any pool entries appended during that batch.

### 4. Pool invariants

1. The pool is **append-only**. Ids are never removed or reused.
2. A pool entry and every blob referencing it **commit in the same redb
   transaction**. `apply_batch_changes` already writes mtimes, metadata, edges
   and tags in one ACID txn (exactly 1 fsync); the pool tail joins it.
3. On load, a blob referencing `id >= pool.len()` marks that note **unindexed**
   and it is reindexed. Fail loud and self-heal; never decode past the end.
4. The pool is mutated only through the ingestion path above.

Decode is lazy and projected:

- Projected property names resolve to pool ids once per query. Blob decoding
  selects properties by numeric id rather than comparing key strings per row.
- Consecutive leading DQL `WHERE` clauses decode only their referenced
  properties first; rows that fail are discarded before full projection.
  Filters after query transformations remain in the normal pipeline.
- Predicate values are still decoded to `TypedValue` for DQL comparison; the
  implementation avoids decoding unrelated properties, not all value decoding.
- The page-row and plugin-port output contracts are intended to remain stable;
  fixture-wide byte-for-byte parity remains unverified.

### 6. Malformed frontmatter

If the YAML block does not parse, the note stores **no frontmatter**. The note
is still indexed (path, tags, links, tasks, leaf kind all unaffected) and no
error is raised. Four files in the fixture vault already hit this; it is a
normal input, not a failure.

### 7. Versioning

The blob gets its own `BLOB_VERSION` constant, independent of `DB_VERSION`. A
change to either the tag set or the payload layout is a version bump plus a
one-time reindex — exactly the mechanism ADR-079 established.

---

## Consequences

The following figures are prototype measurements from the original design,
not a remeasurement of the current implementation. Current fixture evidence
and its limitations are recorded under Verification.

| representation | total RSS | per note |
|---|---|---|
| raw `serde_yaml_ng` DOM (original baseline) | 53.3 MB | 2556 B |
| flattened `Vec<(String, TypedValue)>` (prototype) | 16.4 MB | 785 B |
| interned + encoded blob (prototype) | **3.3 MB** | **161 B** |

Those three come from a single measurement pass (so the comparison between them
is apples-to-apples). The DOM reads 55.5 MB when measured by the method in
Context — a ~4% spread between two allocation sequences, which does not affect
any conclusion here.

The encoded total decomposes as ~2.3 MB of blobs + 0.1 MB value pool (2,803
strings) + ~0.0 MB key pool (15 keys) + per-note struct headers. **16× smaller
than the original baseline, and ~1.7× the `FileMetadata` structs rather than ~30×.

Verified lossless: all 21,865 notes encoded and decoded, compared to the
flattened form — **0 mismatches**.

Beyond RAM:

- `serde_yaml_ng::Value` leaves the hot path entirely. Frontmatter is parsed
  once at index time into `TypedValue`s, encoded, and the DOM dropped.
- `TypedValue` (48 B) becomes **transient** — it exists only while decoding a
  row being rendered, not for 25k notes.
- DQL resolves property keys to pool ids once per query and locates serialized
  keys by id. Predicate values are still decoded to `TypedValue`.
- Before this change, `frontmatter_serde` persisted a JSON string per note;
  warm loading rebuilt a YAML DOM from 21,865 strings. The new path loads
  encoded bytes instead. A current warm-hydration smoke measured 84 ms; it is
  one run, not a comparative benchmark.

### On-disk (redb cache) — original prototype figures

| store for the 25k vault | total | per note |
|---|---|---|
| before change: JSON string per note (`frontmatter_serde`) | 3.3 MB | 157 B |
| prototype: blob per note + one pool | **2.1 MB** | 99 B |

The original probe reported a smaller frontmatter storage figure, but its scope
is not documented enough to compare with the current full `VaultDb::persist_vault`
file size. Do not treat these numbers as a complete-database comparison.

The original prototype estimated a 16× RAM reduction. The current run did not
measure an apples-to-apples memory delta, so that estimate is not yet confirmed.

Costs, stated plainly:

- ~250 lines of encode/decode machinery plus the pool, replacing "call
  `serde_yaml_ng::from_str`".
- One new invariant (pool/blob atomicity) and one new failure mode
  (dangling id), both handled by §4.
- The pool only grows. Editing away the last `done` leaves its entry behind
  (~20 B). Compaction is possible offline and is **not** built now.
- Decoding is now a versioned data format that must fail into a reindex.

---

## Alternatives considered

| alternative | verdict |
|---|---|
| **Flatten only** (drop the DOM, keep `Vec<(String, TypedValue)>`) | 16.4 MB — a real 3× win for far less code, but still 8× the structs, and the intermediate type is discarded if the blob ever lands. Rejected as a result, available as a fallback if the blob is rejected. |
| **Move frontmatter off-heap into redb** | A DQL table scan over 25k notes becomes ~25k disk reads ≈ 25–125 ms per query against a 150 ms budget. Rejected. |
| **Tantivy fast fields** (columnar, mmap) | Architecturally the right tool and RAM → ~0, but needs a JSON fast field in the search schema and couples `basalt-tables` to `basalt-search`. Revisit if 3.3 MB ever matters. |
| **Blob with inline strings instead of ids** | ~4.5 MB, but removes the pool, the atomicity rule and the dangling-id failure mode entirely. The honest simpler option; rejected here because id comparison also makes filters integer work. |
| **Keep the DOM, compact it** | Measured ~40 MB. Noise. |

---

## Non-goals

- Shrinking `TypedValue` (48 B, driven by `Link { name, path }`). Separate
  change, and it becomes transient under this design.
- Any change to `TaskData` (see ADR-079 discussion; its write-only-looking
  fields are spec'd by ADR-040 and are kept).
- Canonicalising or type-coercing property values. Values are stored as
  written; interpretation stays in `TypedValue`/DQL.
- Pool compaction.
- Anything written back to note files. **The note text on disk remains the
  only source of truth; the pool and blob are a derived index and are always
  rebuildable by reindexing.**

---

## Implementation Notes

Implemented surface:

- `basalt-types`: `FrontmatterPool`, blob encode/decode, projected decoding,
  and `BLOB_VERSION`; `FileMetadata::frontmatter` stores encoded blobs.
- `basalt-parser`: extraction parses frontmatter to typed values; the
  `Vault`-owned pool interns strings during encoding. YAML parsing behavior
  remains unchanged.
- `basalt-vault`: `Vault` owns metadata and the pool; `VaultDb` persists the
  pool with metadata and validates ids on load.
- `basalt-graph`: graph construction does not depend on or thread the pool.
- `basalt-tables` / plugin port: shared decoder is used and decode errors
  propagate; DQL key lookup uses ids and leading filters decode only referenced
  properties before full projection.
- `VaultDb`: schema version 5 and a pool table.

Verification required before this is marked Implemented:

1. Round-trip every note in the 25k fixture — **measured in a release probe:
   21,865/21,865 frontmatter-bearing notes matched `yaml_to_typed_pairs` with
   zero mismatches.**
2. Byte-for-byte parity of `page_row` and plugin-port output: **not run**.
   Typed-pair parity does not prove final output formatting parity.
3. RSS delta (expected ~53 MB → ~3 MB): **not verified**. The release probe
   sampled a 304.1 MiB process peak across indexing, parity reads, DQL, and
   redb work; this is process-wide, sampled every 50 ms, and not comparable to
   the frontmatter-only allocator delta in the original measurement.
4. Warm boot and redb size: **smoke-measured** at 84 ms hydration and
   67,907,584 bytes for the whole populated redb file. This is not comparable
   to the earlier frontmatter-only size estimate. The same probe measured
   1,972,910 blob bytes and 33,980 pool string bytes; these exclude allocator
   and container overhead. One run only; not a benchmark distribution.
5. Crash-window test: **not run**. Kill between intern and commit; confirm the
   load-time guard reindexes exactly the affected notes and never decodes out
   of bounds.

Additional DQL smoke evidence: the release probe ran
`TABLE file.name WHERE cssclass = "journal"` in 13 ms and returned the expected
3,610 rows. One fixture-selected query; not a performance distribution.

---

## Measurement fixtures

The prior prototype harnesses were under `/tmp/basalt`; that directory was
unavailable during implementation. A temporary release probe against
`/home/pranav/Documents/temp_vault_1` was used for the measurements above and
removed afterward. It indexed 25,029 notes from the fixture's 25,019 Markdown
files. The probe was a one-off and is not a reproducible checked-in benchmark;
the 304.1 MiB process RSS is a sampled peak, not an allocator delta.

## Amendment (ADR-107, 2026-11-16)

The change journal records family masks, not YAML payloads, so pair interning and
the per-note blob encoding are unchanged.
