# Tag query and operations

- Status: accepted
- Absorbs: ADR-112, ADR-113

`tag:` is the only tag keyword; the operand selects one of three patterns. `tag:a/b` matches the subtree (`a/b` plus every child — Obsidian parity), `tag:a/b/` matches descendants only (children, excluding `a/b`), and `tag:*/leaf` matches any tag whose last segment is `leaf` at any depth. A leading `#` is stripped so Obsidian spelling keeps working. Exact match is composition (`tag:a/b -tag:a/b/`), negation is file-level (`-tag:a/b`), and `OR`/parentheses are grouped by the shared expression parser. Operands match whole segments: `a/b` covers `a/b` and its children but not `a/bc`. Every tag operand compiles to exact `TermQuery`/zero-distance prefix clauses — no range scans over the dictionary and no regex; partial operands are completed by the tag picker, not a fuzzy term.

Three fields replace the old single split-by-punctuation field, driven by `TagKey`: `tag_path` (`STRING`, multi-valued, one value per ancestor — subtree is exact term plus `a/b/` prefix, descendants is prefix only), `tag_leaf` (`STRING`, multi-valued — `*/leaf` without a dictionary scan), and `tag_text` (`SimpleTokenizer` + `LowerCaser` — plain words and regex still find `#architecture`). `update_document` adds each ancestor path and leaf explicitly so no tokenizer can split the `/` away. `TagPattern { Subtree(TagKey), Descendants(TagKey), Leaf(TagSegment) }` is the operand abstraction: the compiler maps variants to clauses, non-index consumers call `TagPattern::matches(&TagKey)` for ground truth, and the grammar fixture asserts the two agree so they cannot drift. `Exact` is deliberately absent — it is `Subtree ∧ ¬Descendants`. `tantivy/query/` replaces `scoped_query.rs` with `QueryExpr`, `parse` and `scoped`; `TagPattern` lives in `basalt-types` for the wire, saved queries and plugin ports. Tag patterns are index-exact and keep `limit` retrieval; only line/block/section/task clauses trigger the full-candidate body scan. `:t` filters on a `has_task` term written when the body has a checkbox line; `DocumentKind::Calendar` gets the `:k` scope prefix.

Rename previews its blast radius: `plan_tag_rename(old,new)` answers `{ oldTag, newTag, notes, subtags, files }` from the tag index (exact holders plus descendants, deduplicated, capped at 50 sample paths) and writes nothing; the pane confirms `N notes`, `M subtags`, then `tag_rename` runs. The plan is a count, not a byte-level promise — apply still rescans disk because the index can lag. Undo is one bounded in-memory snapshot: previous bytes are stored in `AppState.tag_undo` (vault root + `(path, bytes)`) after all writes and index upserts succeed, capped at 64 MB; over the cap the slot is cleared (the operation succeeds without a partial restore). `undo_tag_rename` writes back through the same choke point (self-write markers first, rollback on failure, vault + search upsert) and consumes the snapshot. `tag_delete` is `tag_rename` with an empty replacement and shares the machinery.

The Tags pane also answers browsing questions from the derived index: a virtualized notes scope (entered from a row's "Browse notes" or the Untagged row, left with Back — no second pane or tab type), an `Untagged (N)` row shown only when N>0 (a note whose only tags the identity layer rejects counts as untagged), and one muted hygiene line `N tags · M used once` where a singleton carries exactly one note. Notes open through `ViewServices.openNote(path)`, never a second navigation path; a view mounted without the provider degrades to a no-op open and still renders.

**Invariants:**
- `*` is legal only as the first segment of a leaf pattern (`*/leaf`); anywhere else the operand is invalid and yields no results. A trailing `/` on a leaf pattern is invalid.
- No second operator (`tag=`), no regex inside `tag:`, no mid-path wildcard (`a/*/b`).
- Body-scoped clauses (`line:`, `block:`, `section:`, `task:`) stay on the top-level AND path; a body filter cannot decide an OR branch or a negation, so such a query is invalid (no results), never silently approximated. Negation and grouping apply only to index-decidable leaves.
- Case-insensitive matching comes from canonical `TagKey` terms for free; partial operands no longer prefix-match, by design.
- The schema change wipes and rebuilds the Tantivy index on first open; the rebuild cost at 25k must be measured and reported with the change. Tag text is indexed twice (identity fields plus `tag_text`) and `tag_path` duplicates ancestor paths — both deltas are measured, not assumed.
- Undo snapshots are per `AppState` (tests and parallel sessions are isolated), refused across vaults, and consumed after one use; a second undo reports "nothing to undo". They are deliberately not persisted. Undo goes through the canonical write path so the watcher stays quiet and the index matches disk; a rename dialog blur cancels rather than silently committing.
- Emptying a frontmatter list writes `tags: []` — a bare `tags:` key is invalid for the indexer.
- Untagged and hygiene reads are O(holders) or one metadata pass with no disk access; holder lists come from the derived index and cannot include deleted notes.

**Rejected — do not reintroduce:**
- A second tag operator, regex inside `tag:`, or mid-path wildcards — each multiplies syntax for a case the three patterns or composition already cover.
- An `Exact` variant of `TagPattern` — it duplicates `Subtree ∧ ¬Descendants`.
- A fourth scope operator or a second navigation path for tag browse notes.

**Known gaps:** untagged and hygiene are recomputed on pane mount (not revision-driven) — note edits update tag counts but not the untagged number until remount; the notes scope lists exact holders only (inclusive-child browsing is a `tag:parent` search); no co-occurrence or progressive filtering; alias expansion, saved queries and toggle semantics are deferred.

**Non-goals:** multi-word tags, saved queries, alias/synonym resolution, tag pages, graph tag sizing, undo across restart, tag records and tag counts (owned by ADR-108).
