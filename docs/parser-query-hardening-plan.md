# Parser & Query Hardening — Sequenced Implementation Plan

**Status:** working plan (not an ADR). Written 2026-10-19.
**Scope:** `crates/basalt-parser` plus the four call sites that pay its cost —
`crates/basalt-vault` (indexer / db), `crates/basalt-kanban` (classification),
`crates/basalt-types` + `crates/basalt-tables` (comparison and query execution),
`crates/basalt-napi` (rename / asset commands).

This document only sequences work and records the evidence behind each item. It does not
decide architecture: two items below (frontmatter parse unification, the tag contract)
change behaviour owned by ADR-015 / ADR-034 and must amend those ADRs rather than drift
from them.

---

## 0. Ground rules

1. **Tree state (re-checked 2026-10-19 19:46, HEAD `2c7d5cbd`).**
   - **ADR-080 landed.** `2c7d5cbd` "Implement compact vault frontmatter storage", on top of
     `ae16fd50` (`FileMetadata` 360 → 80 B) and `1cea2b74` (fence skipping, links kept in
     tasks/headings). **Step 0 is done**, except that
     `docs/adr/boot-vault/080-frontmatter-interned-encoded-storage.md` still says "Proposed — design only,
     no code written" — a stale Status line, not a gap in the code.
   - **In flight, uncommitted: a `basalt-tables` task-query refactor.** `task_query/{dql.rs,filter.rs}`
     deleted; `from_dql.rs`, `from_wire.rs`, `plan.rs`, `predicate.rs` added; `page_row.rs` cut
     from ~470 to 238 lines; `engine.rs` now calls `execute_dql_task_query(vault, &plan)`, so the
     TASK path is driven by the parser's `QueryPlan` instead of its own DQL parser. It compiles
     (`cargo check -p basalt-tables`) and its tests pass (`cargo test -p basalt-tables
     -p basalt-types`, 12 binaries, 0 failures) but it is unreviewed and uncommitted.
   - **`basalt-parser`, `basalt-vault`, `basalt-kanban` are clean**, so every anchor in steps 1, 2,
     3 and 5 below still resolves. Only step 4's anchors moved (§6).
   - Two consequences for this plan: the parser's dialect bugs now gate the whole TASK path too
     (`from_dql.rs:42` casts `DataCommand::Limit(u64) as usize` exactly like `engine.rs:217/308`),
     and step 4 must be written on top of the refactored `page_row.rs`, not the pre-refactor one.
2. **Line anchors** are against the tree at writing and will drift.
3. **Measurement caveat.** All numbers in §13 were taken on a loaded box (`powersave` governor,
   load average ~4) and two criterion baselines were overwritten during the audit
   (`target/criterion/parse_metadata_25k/*/new/estimates.json` and
   `target/criterion/query_execution/sort_limit/25000/new/estimates.json`). Ratios are stable,
   absolutes are only comparable at one machine state. Re-baseline before quoting numbers.
4. **Every step ends with the repo gate:** `bun run lint && (cd apps/desktop && bunx tsc --noEmit)`
   and `cargo clippy --workspace --all-targets -- -D warnings`. Steps that touch
   `basalt-types`/`basalt-tables`/`basalt-vault` additionally run the targeted `cargo test`.

---

## 1. Why this order (churn minimisation)

Rules applied, in priority order:

| Rule | Consequence |
|---|---|
| One pass per file where possible | Steps are grouped by crate/file, not by severity alone. |
| Cached data changes batch together | B1/B2/B3/B4/C8 all change what `FileMetadata` contains → **one** `DB_VERSION` bump and **one** user reindex, in step 2. Doing them separately costs three reindexes for no benefit. |
| Crash and parse-error fixes before performance | Step 1 ships before any benchmark work: an abort loses unsaved editor state, and a common valid query failing to parse outranks a 30 % speedup. |
| Changes with app-side callers are grouped | Step 5 keeps `link_rewrite.rs` and the native rename command in one commit. |
| Contract changes last | Step 6 changes the frontmatter grammar contract; it needs an ADR-015 amendment and a differential test harness first. |

Sequence overview:

| Step | Theme | Crates/files | Cache impact | User-visible effect |
|---|---|---|---|---|
| 0 | Land ADR-080 | `basalt-types`, `basalt-parser`, `basalt-vault`, `apps/desktop` | version bump (ADR-080) | none beyond one reindex |
| 1 | DQL dialect + crash hardening | `basalt-parser/src/query/*` | none | valid queries stop failing; no more process abort |
| 2 | Metadata semantics (B1/B2/B3/B4/C8) | `basalt-parser/src/{metadata.rs,frontmatter.rs,walk.rs}`, `basalt-vault/src/db.rs` | **one** `DB_VERSION` bump | phantom tags/links disappear; one tag node per tag |
| 3 | Classification guard | `basalt-kanban/src/lib.rs` | none | cold index ~40 % faster |
| 4 | Deterministic read path + date compare | `basalt-types/src/value/compare.rs`, `basalt-tables/src/engine.rs`, bench | none | stable row order; date sorts 31× |
| 5 | Wikilink rewrite batch | `basalt-parser/src/{link_rewrite.rs,metadata/links.rs}`, native rename | none | rename stops hanging on malformed notes; markdown links stop rotting |
| 6 | Frontmatter parse unification | `basalt-parser/src/frontmatter*` | contract change | editor and DQL finally agree on block scalars / nested maps |

---

## 2. Step 0 — Land ADR-080 (DONE)

**Status: done in `2c7d5cbd`** (kept here for the record and for the one loose end).

**Remaining loose end:** flip `docs/adr/080-*.md` Status from "Proposed — design only, no code
written" to `Implemented` and record the measured store sizes that `ab91df78` already added, so
the ADR stops contradicting the committed code. Trivial doc fix — skips the review loop.

**Done before this plan could start:** the blob encoding + pool are committed, `FileMetadata`
carries `Option<FrontmatterBlob>` (80 B, `serde(default)`), `page_row.rs` decodes through
`decode_frontmatter_pairs`, and `db.rs`'s warm-boot pool test exists.

---

## 3. Step 1 — DQL dialect and crash hardening

One file-pair (`query/plan.rs`, `query/expr.rs`) plus their test modules. No cache impact, no
cross-crate ripple.

### 3.1 `SORT <field>` without an explicit direction cannot be followed by another command

**Evidence (reproduced):** `TABLE file.name SORT file.name LIMIT 5` →
`Err(Trailing("LIMIT 5"))`. Same for `SORT x WHERE …`, `SORT a ASC, b LIMIT 5`,
`LIST SORT due LIMIT 10`. `SORT x` alone parses; `SORT x DESC LIMIT 5` parses. This is ordinary
Dataview; every bench in `crates/basalt-tables/benches/query_execution.rs` dodges it by writing
an explicit `ASC`/`DESC`, which is why it went unnoticed.

**Cause:** `sort_field` (`plan.rs:59-67`) ends with `multispace0`, which eats the whitespace that
the command list at `plan.rs:125` (`separated_list0(multispace1, data_command)`) needs as its
separator.

**Change:** make the whitespace part of the direction parse, not trailing:
`pair(simple_expr, opt(preceded(multispace1, sort_direction)))`. Keep the comma list
(`separated_list1(tuple((multispace0, char(','), multispace0)), sort_field)`) unchanged.

**Tests:** extend `crates/basalt-parser/src/query/tests/sort_limit.rs` with the four shapes above
and one negative (`SORT` with no field is still an error).

### 3.2 `DESC`/`ASC` lack a word boundary

**Evidence:** `SORT file.name DESCENDING` → `unexpected trailing text: ENDING`.
**Change:** apply the boundary pattern already used by `in_op` (`expr.rs:180-190`) after the
`tag_no_case` match, so the failure is a clean "not a direction" rather than a fragment error.
Not a correctness bug (neither spelling is a Dataview keyword) — pure error-message quality, so
bundle it here while the file is open.

### 3.3 `LIMIT` overflow silently becomes zero rows

**Evidence:** `LIST LIMIT 99999999999999999999` → `DataCommand::Limit(0)` end-to-end → 0 rows.
**Cause:** `plan.rs:101`, `s.parse().unwrap_or(0)`.
**Change:** replace with `nom::combinator::map_res` returning a real `ParseError`. Also audit the
`*n as usize` casts of `Limit(u64)` (`engine.rs:217`, `engine.rs:308`, and `task_query/from_dql.rs:42`) — harmless on x64,
truncating on 32-bit; use `usize::try_from` with a documented ceiling.
**Test:** `query/tests/errors.rs` — overflow is `Err`, `LIMIT 0` is still a valid empty result.

### 3.4 Unbounded recursion aborts the process

**Evidence:** 6 000 nested parens parse on an 8 MB main stack; 8 000 abort with
`fatal runtime error: stack overflow` (exit 134, uncatchable). DQL execution runs in
`spawn_blocking` (`crates/basalt-napi/src/commands/query.rs`), i.e. a ~2 MB stack, so the real
threshold is roughly **1 200–1 600 parens ≈ 2.5 KB of query text** — and query text comes from
note content, so a pasted note aborts the app and any unsaved editor state with it.

**Change:** thread a depth guard through the three recursive entry points — `paren_expr`
(`expr.rs:276-282`), `where_not` (`expr.rs:234-244`), `call` (`expr.rs:86`) — and return
`nom::Err::Failure` past a cap (64). Least invasive: a `thread_local!` counter with an RAII guard
so early-return paths cannot leak depth.
**Test:** a 10 000-deep query must return `Err` and must not abort (a test that aborts kills the
runner, so assert on the `Err`).

**Verification:** `cargo test -p basalt-parser`, plus a manual `LIST SORT due LIMIT 10` through
the running app.

---

## 4. Step 2 — Metadata semantics batch (one `DB_VERSION` bump)

Four behaviour changes that all alter what `extract_metadata` writes into the cache, so they ship
together with **one** `DB_VERSION` bump (`crates/basalt-vault/src/db.rs:28`, currently `5`) and
**one** forced reindex. Splitting them costs the user a reindex per fix.

### 4.1 Malformed YAML leaks the frontmatter block into the body scan (B1)

**Evidence:** `---\nbad: [unclosed\ntitle: "see #todo and [[Ghost]]"\n---\nbody #real` yields
`tags = ["real", "todo"]` — the `#todo` inside a quoted YAML value is indexed as a real tag. (The
`[[Ghost]]` link appears with *valid* YAML too — frontmatter refs are extracted on purpose — so
only the tag leak is diagnostic.)

**Cause:** `metadata.rs:41`, `Err(_) => return 0` — the body scan then starts at byte 0 and
re-reads the frontmatter as markdown.

**Change:** on YAML error return `frontmatter_body_offset(input)` (`frontmatter.rs:184-195`)
instead of `0`. The closing fence is structural; whether the YAML inside it parses is not.
**Behaviour note:** malformed-YAML notes lose their declared tags/links entirely instead of
leaking YAML text. Strictly less wrong. There is no diagnostic channel in `FileMetadata`; do not
invent one here.

### 4.2 UTF-8 BOM disables frontmatter entirely (B2)

**Evidence:** `"\u{feff}---\ntags: [a]\n---"` → `frontmatter.is_some() == false`; with a body,
the same leak as 4.1 appears. Also breaks the editor (`parse_frontmatter(BOM).entries == 0`).

**Cause:** `fm_bounds` (`frontmatter.rs:156-180`) requires `starts_with("---\n")` at byte 0.

**Change:** treat a leading U+FEFF as a 3-byte offset and check the fence at `bom`, returning
`open = 4 + bom`. **Widen `open`; never slice the input** — every span in the editor model is an
absolute UTF-16 offset, and a shifted base silently corrupts surgical edits.

### 4.3 A fence inside a YAML block scalar swallows the body (B3)

**Evidence:** `---\nexample: |\n  ```\n---\nbody #realtag [[RealLink]]` → `tags = []`,
`links = []`. Needs an odd number of fence-ish lines inside the frontmatter (a balanced pair is
harmless), which is why it survived.

**Cause:** `fence_ranges` (`metadata.rs:69-96`) scans the whole document, frontmatter included,
while the fence index is consumed by a body-only scan.

**Change:** compute fences over `&input[body_start..]` and add `body_start` back to the returned
offsets (or give `fence_ranges` a `start` parameter). Do not also try to share ranges with
`scan_inline_fields` — it is already body-scoped and short-circuits on `memmem("::")`; the saving
is ~0 and the coupling is not worth it.

### 4.4 `embeds` and `aliases` break the dedupe contract (C8)

**Evidence:** `![[img.png]]\n![[img.png]]` → `embeds = ["img.png", "img.png"]`;
`aliases: [z, a, z]` → `["z", "a", "z"]`, while `links`/`tags` are sorted and deduped
(`metadata.rs:198-201`). Consumers then dedupe defensively, including an O(n) `contains` plus a
`to_string()` allocation per insert in `crates/basalt-vault/src/asset_index/mod.rs:97`.

**Change:** mirror the existing `sort_unstable()` + `dedup()` for `embeds` and `aliases` in
`extract_metadata_inner`.

### 4.5 Frontmatter tags keep their `#` (B4) — the highest user-visible item

**Evidence:** `---\ntags: ["#work"]\n---\n#work` → `tags = ["#work", "work"]`, and the graph
keys tag nodes by the raw string (`basalt-graph/src/graph.rs:94`) → **two nodes for one tag**.
Nine defensive `trim_start_matches('#')` sites exist across the repo (`basalt-tables/src/page_row.rs:233`,
`task_query/filter.rs:129`, `basalt-vault/src/snapshot.rs:192,234`, `basalt-search/.../search.rs:221`,
`basalt-task/src/serializer.rs:71`, `apps/desktop/.../tasks/mod.rs:393`, …).

**Change:** normalise at the source — `extract_tag_like`
(`crates/basalt-parser/src/frontmatter/walk.rs:46-58`) strips a leading `#` (and drops entries
that become empty), matching what the inline `#tag` scanner already emits. Leave the defensive
strips in place (harmless) and leave `basalt-tables/src/expr.rs:296-308`, which re-adds `#` for
display, alone.
**Precondition:** this is a tag-contract change under ADR-034's metadata pass — record it there.

### Tests and consumer sweep for step 2

- `crates/basalt-parser/src/metadata/tests.rs`: BOM, malformed-YAML steering, fence-in-frontmatter,
  embed/alias ordering, `tags: ["#work"]` + body `#work` collapsing to one tag.
- `crates/basalt-vault`: one test asserting a single tag node after both spellings.
- Sweep after normalisation: tags pane (`apps/desktop/src/renderer/features/vault/components/TagsView.tsx`),
  `vault.all_tags()` / `tag_counts()`, and the Tantivy `tags` field.

**Verification:** `cargo test -p basalt-parser -p basalt-vault -p basalt-tables -p basalt-graph`,
then cold boot on a real vault and check the Tags pane and graph for the duplicate `#work` node.

---

## 5. Step 3 — Leaf-classification guard

**Goal:** stop parsing every markdown note as a kanban board, a calendar, and a drawing.

**Evidence:** `classify_leaf` (`crates/basalt-vault/src/leaf.rs:23`) costs 3.6–4.0 µs/note, of
which `is_kanban_content` is 3.2–3.4 µs, because `is_kanban_content`
(`crates/basalt-kanban/src/lib.rs:25-30`) runs a full lossless board parse
(`Vec<String>` per line, `parse/mod.rs:28-31`) to read one frontmatter key. A
`memmem("kanban-plugin:")` necessary-condition guard measures 0.063–0.154 µs — **26–73× cheaper**.
`is_calendar_content` (0.22–0.23 µs) and `is_drawing_content` (0.09–0.12 µs) need nothing.

**Where:** inside `basalt-kanban` itself — AGENTS.md forbids third-party plugin markers in the
core indexing/parsing crates, and this crate already owns the marker string and its scan.

**Change:** `if memmem::find(content.as_bytes(), b"kanban-plugin:").is_none() { return false; }`
before `parse_kanban` (use `content.contains(...)` if you would rather not add `memchr` to a leaf
crate). **Do not** classify from the already-parsed frontmatter of `extract_metadata`:
`is_kanban_content` requires a *successful structural parse* in addition to the marker, and
classifying on the marker alone would flip broken boards into the kanban view, breaking the
fail-soft contract in ADR-042 §2.7.

**Payoff multiplier:** classification runs three times per note — `indexer.rs:130`,
`vault.rs:60`, `search_state.rs:52` — so the guard pays 2–3×. Unifying those three call sites
(and having search consume `FileMetadata.leaf_kind`) is a separate, larger change; do not bundle
it here.

**Tests:** malformed board with the marker → still `false`; board without the marker → `false`;
normal board → `true`.

**Verification:** `cargo test -p basalt-kanban -p basalt-vault`, then time
`cargo run --release --example measure_parse -- <vault>` before/after.

---

## 6. Step 4 — Deterministic read path and date comparison

Runtime-only; nothing cached changes, so no version bump. Two files plus one bench.

### 6.1 Unsorted query order is per-process randomised (B7)

**Evidence:** three processes returned three different orders for `TABLE file.name FROM #t`.
**Cause:** `build_page_rows_projected` iterates `vault.notes()`, which iterates
`HashMap<NodeId, FileMetadata>` (`basalt-graph/src/graph.rs:32,245`). The same vault renders
differently after every launch, and sort ties inherit that order.

**Change:** default order = path order, applied in `engine.rs:176` (`execute_query`) **only when
the plan contains no `Sort` command**, so a sorted query does not pay for it twice. Measure first:
sorting 25k paths costs ~3 ms, sorting NodeIds ~20 µs but yields an order users cannot predict.
If the 3 ms is unacceptable for the unsorted case, take the NodeId order and document it.

### 6.2 Sort ties are unstable and differ between code paths (B8)

**Evidence:** with all-equal keys, `SORT priority ASC LIMIT 5` (heap path, `engine.rs:100-129`)
and `SORT priority ASC` (stable path, `engine.rs:132-170`) disagree.

**Change:** add a total-order tie-break to **both** comparators — `TopKNode::cmp`
(`engine.rs:89-97`) and `sort_rows_schwartzian` — using `PageRow.path` (groups tie-break on the
rendered group key, which is unique by construction, as `compare_keys` already does for tasks in
`task_query/sort.rs:125-126`).

### 6.3 Date comparison re-parses on every comparison (E5)

**Evidence:** `compare_typed(Date, Date)` = 289 ns, dominated by two `chrono` parses
(`chrono::NaiveDate::parse_from_str` ≈ 156–223 ns) inside the comparator
(`crates/basalt-types/src/value/compare.rs:59-65`). A 25k-row date sort measures 8.5–9.5 ms,
while 10-byte ISO strings sort in 0.27 ms with a plain `str::cmp`.

**Change:** fast path in the `Date` arm — when both values are 10-byte ISO-shaped, compare the
strings; keep the chrono/fallback path otherwise. This is exactly equivalent because the existing
fallback already *is* `a.cmp(b)` for unparseable dates, and `YYYY-MM-DD` sorts lexicographically
in chronological order. Leave `DateTime` alone: RFC-3339 offsets break lexicographic order.
Skip the pre-decoded `i64` sort key — it saves a further 0.24 ms but adds a key-normalisation
layer to `engine.rs` for no user-visible gain.

**Bench (required, currently missing):** every existing 25k query bench sorts `priority` (a
Number), so nothing exercises this path. Add a date-sort query and a dated field to
`crates/basalt-tables/benches/query_execution.rs`. Add it as a **new** query/fixture variant —
mutating the existing fixture invalidates every stored baseline.

**Verification:** `cargo test -p basalt-types -p basalt-tables`,
`cargo bench -p basalt-tables --bench query_execution -- 'sort_limit'`.

---

## 7. Step 5 — Wikilink rewrite batch

One parser module pair plus the native rename path, in one commit because the new API is used
immediately.

### 7.1 Unclosed `[[` makes both scanners quadratic

**Evidence (reproduced):** `"[[x ".repeat(n)` — `scan_wikilinks` 1.35 ms at 4 KB, 17.2 ms at
16 KB, **260 ms at 64 KB**; `extract_metadata` 0.07 / 0.33 / 5.68 ms; `rewrite_wikilinks`
1.63 / 15.4 / **255 ms**. A malformed or pasted note freezes an index pass and a rename.

**Cause:** on a failed close, `scan_wikilinks` (`link_rewrite.rs:172-214`) resumes at `i + 1`, so
every opener rescans to EOF; `find_closing_brackets` (`metadata/links.rs:9-23`) does the same
per `[[`.

**Change:** resume at the next `[[` (not `i + 1`) and bound the search at the line end — a
wikilink does not span lines, which is also Obsidian's rule. Use `memchr`/`memmem` to find
openers and closers instead of the byte-at-a-time loop.

### 7.2 `NoteRename` allocates twice per candidate target

**Evidence:** `matches` recomputes `old_stem.to_lowercase()` and `format!("/{old}")` on every call.
**Change:** precompute both in `NoteRename::new` (`link_rewrite.rs:133-138`); apply the same
treatment to `PathRename::prefix_range`, which collects two `Vec<&str>` per call.

### 7.3 Markdown-style note links are indexed but never rewritten (silent link rot)

**Evidence:** `extract_metadata("[Note](Note.md)")` → links `["Note", "Note.md"]` and
`NoteRename("Note").matches("Note.md") == true`, so the file is selected and read during a
rename — but `rewrite_wikilinks` only splices `[[...]]`, leaving `[Note](Note.md)` pointing at
the old filename.

**Change:** add `rewrite_markdown_links(text, &NoteRename) -> Cow<str>` in `link_rewrite.rs`
sharing the same target matcher as `rewrite_wikilinks`, and call it from the rename command
(`crates/basalt-napi/src/commands/notes/rename.rs`) next to the existing rewrite. Cover label
spans, `<...>` destinations, titles (`"..."`), and preserved `#anchor`.
**Out of scope:** markdown *image* links to assets (`![](img.png)`) are not indexed as embeds at
all; fixing that is an asset-index change, not a parser change. Record it as a known limitation
rather than widening this step.

**Tests:** `crates/basalt-parser/src/link_rewrite/tests.rs` for all of the above, plus a
linearity test (a 64 KB unclosed-`[[` document must rewrite without a timeout-class pause).

**Verification:** `cargo test -p basalt-parser -p basalt-vault`,
`cargo test -p basalt-napi` (rename tests), and one manual rename of a note referenced by both
link styles.

---

## 8. Step 6 — Frontmatter parse unification (ADR-015 amendment)

Deliberately last: it changes the frontmatter grammar contract, and until it is scoped the two
existing parsers must keep agreeing on everything step 2 did not touch.

**Problem restated:** `parse_frontmatter` (editor, line walk + one `serde_yaml_ng::from_str` per
value) and the indexer path (one `serde_yaml_ng::from_str` per block) diverge on real YAML:
`desc: |` becomes `Text{""}`, `meta:\n  a: 1` becomes `Null`, keys containing a space or `.` are
dropped — all silently, with no diagnostic. Worse, the block-scalar `value_span` covers only the
`|`, so a properties-panel edit produces invalid YAML (the panel at
`apps/desktop/src/renderer/features/editor/lib/frontmatter.ts:100-104` is a live consumer of those spans).

**Shape of the work (one plan, one ADR update, not incremental patches):**
1. One entry point used by both paths: parse the block once, derive typed entries + spans by line
   scan, and derive refs (links/tags/aliases) from the same mapping.
2. A hand-rolled scalar classifier (null/bool/int/f64/ISO date/quoted/flow-list) with a
   **mandatory** `serde_yaml_ng` fallback for structural values (`{`, `|`, `>`, `&`, `*`, `!`,
   multi-line). Measured: 230 ns for three values versus 5.7 µs through serde — this is where the
   3.6× lives. A single whole-block serde parse alone is *slower* than today's three per-scalar
   parses (6.4–6.7 µs vs 5.8 µs), so "parse once with the same parser" buys nothing.
3. A differential test against `serde_yaml_ng` over a corpus: quote styles and escapes, `yes/no/on/off`,
   `~`, `.inf`/`.nan`, `1_000`, sexagesimal, flow collections, block scalars, anchors/tags,
   multi-document, duplicate keys. A wrong fast path silently changes DQL types, so this test is
   the deliverable, not a nice-to-have.
4. Fix the semantics: block scalars, nested mappings, dotted/quoted keys, and widen `value_span`
   to cover continuation lines before any panel edit can run.
5. Scope `is_ascii` to `input[..close_start]` (`frontmatter.rs:29`): on a 1 MB note the whole-document
   ASCII pre-pass measures 15.1 µs against a 14.5 µs total parse — it *is* the keystroke cost.
6. Dependency decision, recorded in the ADR: stay on `serde_yaml_ng` (a maintained fork of the
   deprecated `serde_yaml`) or move to `yaml-rust2`/saphyr. `yaml-rust2` measured −30 % on
   whole-block parse. Note the family's churn: `serde_yml` unmaintained/unsound
   (GHSA-hhw4-xg65-fp2x), `yaml-rust` unmaintained (RUSTSEC-2024-0320).

**Preconditions:** ADR-015 updated; `crates/basalt-wasm/frontmatter-wasm` rebuilt via
`scripts/build-frontmatter-wasm.sh`; the properties panel's span consumer
(`packages/editor/src/preview/frontmatter.ts`) updated in the same change.

---

## 9. File-churn map

Every file below appears in exactly one step, except the two marked.

| File | Step |
|---|---|
| `docs/adr/080-*.md` | 0 |
| `crates/basalt-parser/src/query/plan.rs` | 1 |
| `crates/basalt-parser/src/query/expr.rs` | 1 |
| `crates/basalt-parser/src/query/tests/{sort_limit,errors}.rs` | 1 |
| `crates/basalt-parser/src/metadata.rs` | 2 |
| `crates/basalt-parser/src/frontmatter.rs` | **2 (BOM) and 6 (unification)** |
| `crates/basalt-parser/src/frontmatter/walk.rs` | 2 |
| `crates/basalt-parser/src/metadata/tests.rs` | 2 |
| `crates/basalt-vault/src/db.rs` | 2 (single `DB_VERSION` 5 → 6) |
| `crates/basalt-vault/src/{leaf.rs, indexer.rs}` | 3 |
| `crates/basalt-kanban/src/lib.rs` (+ tests) | 3 |
| `crates/basalt-types/src/value/compare.rs` | 4 |
| `crates/basalt-tables/src/engine.rs` | 4 |
| `crates/basalt-tables/benches/query_execution.rs` | 4 |
| `crates/basalt-parser/src/link_rewrite.rs` (+ tests) | 5 |
| `crates/basalt-parser/src/metadata/links.rs` | 5 |
| `crates/basalt-napi/src/commands/notes/rename.rs` (+ tests) | 5 |
| `crates/basalt-parser/src/frontmatter*`, `frontmatter-wasm`, editor `frontmatter.ts` | 6 |

The second `frontmatter.rs` touch is accepted: 4.2 is a live bug that should not wait for step 6,
and the BOM fix should be written in the shape step 6 needs (widen `open` in `fm_bounds`, keep
offsets absolute) so the later edit is small.

---

## 10. Verification per step

Run after every step (repo rule):

```
bun run lint
cd apps/desktop && bunx tsc --noEmit
cargo clippy --workspace --all-targets -- -D warnings
```

Step-targeted:

| Step | Command |
|---|---|
| 1 | `cargo test -p basalt-parser` |
| 2 | `cargo test -p basalt-parser -p basalt-vault -p basalt-tables -p basalt-graph` + cold boot on a real vault (Tags pane, graph tag nodes) |
| 3 | `cargo test -p basalt-kanban -p basalt-vault` + `cargo run --release --example measure_parse -- <vault>` before/after |
| 4 | `cargo test -p basalt-types -p basalt-tables` + `cargo bench -p basalt-tables --bench query_execution -- 'sort_limit'` |
| 5 | `cargo test -p basalt-parser -p basalt-vault` + rename tests + manual rename with both link styles |
| 6 | differential corpus test + `scripts/build-frontmatter-wasm.sh` + editor frontmatter widget tests |

Because two criterion baselines were overwritten during the audit, re-run the affected benches
once before starting any step and record the fresh numbers in `docs/benchmark-stats.md`.

---

## 11. Rejected or deferred (do not re-open without new evidence)

| Item | Verdict | Reason (measured) |
|---|---|---|
| Fold the two `fm_bounds` calls | Reject as a perf item | 49 ns/doc = 0.7 %; drive-by only |
| Share `fence_ranges` with `scan_inline_fields` | Defer | Inline fields are already body-scoped and short-circuit on `memmem("::")`; saving ≈ 0 |
| Pre-decoded `i64` sort keys | Reject | Adds 0.24 ms more saving than the `str::cmp` fast path, at the cost of a key-normalisation layer |
| "Parse the block once with serde" as the fix for E2 | Reject | Measured *slower* (6.4–6.7 µs) than three per-scalar parses (5.8 µs) |
| Store `TypedValue` pairs in place of ADR-080's blob | Reject | `TypedValue` cannot be bincode-deserialized (internally tagged → `DeserializeAnyNotSupported`) and pairs encode to 182 B vs 82 B; ADR-080's hand codec is the right answer and already landed |
| "Classify from the already-parsed frontmatter" | Reject | Would flip malformed boards into the kanban view, breaking ADR-042 §2.7 fail-soft |
| nom 7 → 8 (or winnow) | Reject | DQL parse is a cold path, ~µs per query |
| edition 2021 → 2024 | Defer | No perf payoff; only if those crates are being touched anyway |
| Dead `fields.is_empty()` branch (`engine.rs:210`) | Drive-by only | Unreachable (parser requires ≥ 1 field); four lines, no ranking slot |

---

## 12. Open decisions

1. **Default order for unsorted queries.** Path order (predictable, ~3 ms per 25k-row query) vs
   NodeId order (~20 µs, deterministic but arbitrary) vs status quo (randomised per launch).
   Recommendation: path order, measured before committing.
2. **Markdown-link rewrite scope.** Notes only (recommended, self-contained) vs notes + asset
   image links (requires indexing `![](img.png)` as an embed first).
3. **Landing order relative to ADR-080.** Step 2 edits `metadata.rs`, `frontmatter.rs` and
   `db.rs`, which the uncommitted ADR-080 work already touches. Recommendation: land ADR-080
   first (step 0) and bump `DB_VERSION` once for both, so users reindex once instead of twice.

---

## 13. Appendix — measured evidence

25k docs of 313 B unless stated; release build; loaded box (`powersave`); criterion fixtures in
parentheses. Ratios are the reliable part.

| Measurement | Value |
|---|---|
| `extract_metadata` whole doc | 4.4–8.3 µs/doc (criterion `parse_metadata_25k/seq_25k` = 110 ms stored, 199 ms re-run loaded) |
| └ whole-block `serde_yaml_ng` frontmatter parse | 71–84 % of that |
| └ body token scan | 0.23–0.41 µs |
| `parse_frontmatter` (editor / keystroke path) | 3.4–6.1 µs/doc; 14.5 µs on a 1 MB note, of which `is_ascii` over the whole document = 15.1 µs |
| `classify_leaf` (per markdown note) | 3.6–4.0 µs; `is_kanban_content` 3.2–4.7 µs; `memmem("kanban-plugin:")` guard 0.063–0.154 µs |
| `compare_typed(Date, Date)` | 289–399 ns (two chrono parses) |
| `compare_typed(Text, Text)` | 11–12 ns |
| ISO-10B `str::cmp` | 0.5–0.7 ns |
| 25k-row date sort, `compare_typed` vs `str::cmp` | 8.5–9.5 ms vs 0.27 ms |
| unclosed `[[` at 64 KB | `scan_wikilinks` 260 ms, `rewrite_wikilinks` 255 ms, `extract_metadata` 5.7 ms |
| `FileMetadata` | 80 B; cached payload 179 B/note with frontmatter, 97 B without |
| YAML AST heap (pre-ADR-080, 3 keys) | 1418 B/note ≈ 35 MB at 25k |
| frontmatter pair decode (post-ADR-080) | 6.99 ms over 25k blobs, ≈ 55 % of `TABLE file.name, priority` (12.6 ms); a bare `TABLE file.name` (8.2 ms) decodes nothing |
| criterion 25k queries | `table_from_tag` 6.59 ms, `list_sort_limit` 7.30 ms, `sort_limit` 15.90 ms, `scan_and_filter` 17.31 ms, `group_by_count` 11.59 ms, `where_contains_list` 15.38 ms |

Reproduction: the audit's scratch harness lived outside the repo (`/tmp`) and is gone; the repo now
reserves a gitignored `/scratch/` for exactly this (`agent scratch workspace: measurement probes and
one-off harnesses that back the ADRs`, see `.gitignore`). Rebuild the probes there before quoting
numbers. Implementation status as of the re-check: steps **1, 2, 3, 4, 5 and 6 are all still open**;
step 0 is done.
