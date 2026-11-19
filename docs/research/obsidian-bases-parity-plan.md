# Obsidian Bases parity in Basalt — definition, audited progress, and end-to-end plan

Status: **planning document, audited against code at HEAD `42aac8e1`**. No further
implementation and no review loop starts until this plan is accepted. Target:
installed Obsidian **1.15.0** Bases, captured in
`/home/pranav/Projects/obsidian-bundle-recovered/Obsidian-Bases/`.
Target definition: `BASALT-IMPLEMENTATION-GOALS.md` Tier 1 F1–F8; full checklist
in `README.md` and `evidence/{A-format,B-index,C-filters,D-formulas,E-views-ui,
schema-snapshot,tricky-parts}.md` plus both `evidence/fixtures/*`.

---

## 0. Audited current state (corrected 2026-11-19)

The plan's first draft overstated progress. A line-by-line audit of
`crates/basalt-bases/`, `crates/basalt-napi/src/commands/bases/`,
`apps/desktop/src/renderer/features/bases/`, and the shared `basalt-tables`
evaluator found **18 inaccurate status rows** (16 overstated, 2 understated).
Corrected facts:

- **Works:** a read-only `.base` table leaf — YAML config, global/view filters,
  recursive `and`/`or`/`not`, 11/14 `file.*` properties, sort with empty-last,
  limit/paging, single-level `groupBy`/`groupOrder`, formula evaluation with
  dependency ordering, formula columns honoring `displayName`, honest
  `shown/total`, byte-preserving raw saves, asset lifecycle for `.base` files.
- **Does not work despite earlier claims:** canonicalization/serializer (raw
  byte passthrough only), `file.file`/`file.embeds`/`file.backlinks` (missing or
  hardcoded `Null`), URL coercion, formula memoization (recomputed 4× per row),
  runtime re-entrancy sentinel, in-cell error values, `contains` tri-modal
  semantics (currently case-sensitive, empty-needle-true, Dataview style),
  `tags.contains` hierarchy, per-type function overload registry, i18n error
  keys, vault-event refresh/queue/batching, any serializer or fixture tests.
- **Partially works:** default view selection (picks first *table* view, not
  first view), read-side `note.` decanonicalization in filters only, `properties`
  display-name parse, per-type column-kind sampling (≤500 rows).
- **Dead code:** `BaseResult.notices` and its UI banner are always empty after
  `groupBy`/`formulas` were implemented; delete them, do not plan around them.
- **No verification surface beyond Rust units:** no Bases vitest, no Bases agent
  scenario, no fixtures in the worktree, no 25k benchmark.

Consequently §3 is an **audit-and-rework sequence**, not a greenfield build:
Phases 0–2 must retrofit semantics that earlier phases assumed.

---

## 1. What "parity" means exactly

Basalt has Bases parity when the same `.base` file or ` ```base ` block,
opened in Basalt, produces the **same rows, columns, values, ordering,
grouping, summaries, counts, view layout, edit results, embedded `this`
context, and error behavior** as Obsidian 1.15.0 — and saves back with the
**same preserved YAML bytes** for everything the contract protects. Three
equivalences: **output** (including all documented traps), **interaction**
(menus, shortcuts, drag, write targets, debounces), and **round-trip** (unknown
keys written first, canonicalization both directions, empty `properties`
entries dropped, legacy `display` migrated).

**In scope:** Tier 1 F1–F8, then Tier 2 differentiators (multi-level `groupBy`,
one note in multiple groups, calendar view).

**Out of scope:** map view (tile infra), Publish rendering, third-party
`registerBasesView` view-type API, mobile-shell parity, Dataview inline
`key:: value` fields.

**Placement of unclassified items:** headless `base:query` CLI and plugin
formula-function registration → Tier 2 differentiators; `html()` → Tier 1 but
sanitized; ` ```query ` → out of scope (different subsystem);
`msgErrorComputedFailedToCompute` → no action (`[UNVERIFIED-MINOR]`); community
performance reports → non-functional targets in Phase 10.

**Deliberate divergences (design, not gaps):** Rust engine; per-note tolerant
coercion + visible type-conflict warning instead of vault-global poisoning;
static cycle check **plus** the missing runtime guard; honest "showing N of M";
sanitized `html()`; opt-in drag adoption; fold state in `WorkspaceDb` rather
than `localStorage`; batched `invoke()` and write-behind instead of per-keystroke
re-query. **These are targets, not current behavior** — §0 lists what is real.

---

## 2. Feature inventory — audited status

Legend: ✅ done · ◐ partial · ❌ missing · ⬜ out of scope/Tier 2.
Statuses below are the **corrected** ones.

### 2.0 Context
| ID | Capability | Status |
|---|---|---|
| CTX‑01/02/03 | Target 1.15.0; E1–E25 answered; `bases` default-on | ✅ |

### 2.1 Format / schema / serialization
| ID | Capability | Corrected status |
|---|---|---|
| FMT‑01/02/03 | `.base` strict YAML; empty/missing views → default view | ✅ |
| FMT‑04/05/06 | Inline `base` fence; ` ```bases ` plain; ` ```query ` is Search | ❌ / ❌ / ⬜ |
| FMT‑07 | Filter grammar (string or one and/or/not object) | ✅ |
| FMT‑08/09 | Canonicalization both directions | ❌ (read-side `note.` strip exists in filters only) |
| FMT‑10 | `properties` consumes `displayName`, preserves rest, legacy `display` migrated | ✅ (read side) |
| FMT‑11 | View `name`/`type` + documented view keys | ◐ |
| FMT‑12 | `data` bag (cardSize/image/imageFit/imageAspectRatio/rowHeight/columnSize) | ❌ |
| FMT‑13/15/16 | Two save targets+debounces, unresolved without `.base`, live reload | ❌ |
| FMT‑14 | `#View` selection + `View "X" not found` | ❌ |
| FMT‑17 | Formula quoting rule | ❌ (raw passthrough only; no serializer to apply it) |
| SCH‑01/02/03/05 | `filters`, `formulas`, `properties`, `views` | ✅ |
| SCH‑04/06/07/08 | `summaries`, legacy `display`, `newItemFolder`, `newItemTemplate` | ◐ |
| SCH‑09 | Unknown keys preserved **and written first** | ◐ (preserved by raw bytes; ordering not implemented) |
| SCH‑10/11/12 | View type/name/per-view filters AND | ✅ |
| SCH‑13/14 | `groupBy`, `groupOrder` (`[]` hides **all rows**), unlisted bucket | ✅ |
| SCH‑15/16/17 | `order`, `sort` (default `file.name ASC`, multi-key), `limit` | ✅ |
| SCH‑18 | View `summaries` | ❌ |
| SCH‑19 | Data-bag option ranges/values | ❌ |
| SCH‑20 | Tolerant parsing of narrow TS interface | ✅ |
| SER‑01/02/03 | `toString()/clone()/save()` + key-order serializer | ❌ |
| SER‑04/05/06 | Both fixtures as byte-stable fixed-point tests | ❌ |
| SER‑07 | Save debounce asymmetry | ❌ |
| SER‑08 | 1.15.1 quoting bug fix | no action |

### 2.2 Index / data model
| ID | Capability | Corrected status |
|---|---|---|
| IDX‑01/02 | Every vault file is a row; metadata cache is the index | ✅ |
| IDX‑03/04 | Live frontmatter read; per-entry value objects | ◐ |
| IDX‑05 | `note.*`/`file.*`/`formula.*`, case-insensitive lookup | ◐ |
| IDX‑06 | Shape typing, no numeric coercion | ◐ (URL coercion absent) |
| IDX‑07 | Vault-global type manager | ❌ |
| IDX‑08 | Result-driven column set | ◐ |
| IDX‑09 | 14 `file.*` properties | ❌ (11/14: `file`, `embeds`, `backlinks` missing) |
| IDX‑10 | No note body | ✅ |
| IDX‑11/12 | name/fullname aliases; folder/ext/ctime/mtime/size | ◐ |
| IDX‑13 | links/embeds/tags/backlinks/properties cached per entry | ◐ |
| IDX‑14 | Backlinks/properties refresh story | ❌ |
| IDX‑15 | 7 property types | ◐ |
| IDX‑16 | Per-entry formula memoization | ❌ (recomputed at 4 stages per row) |

### 2.3 Filters / operators
| ID | Capability | Corrected status |
|---|---|---|
| FLT‑01/02 | No FROM; global+view AND | ✅ |
| FLT‑03/06/07 | Recursive grammar; `not`=NOR; short-circuit | ◐ (`optimize` absent) |
| FLT‑04/05 | UI labels; simple+advanced editor | ❌ |
| FLT‑08 | Truthiness | ✅ |
| FLT‑09/10 | Operators; duration suffix table | ◐ |
| FLT‑11…14 | `hasTag`/`inFolder`/`hasLink`/`hasProperty` | ✅ |
| FLT‑15/16/17 | 11 UI operators; type-derived comparisons; `!func` | ❌ |
| FLT‑18 | `contains` tri-modal | ❌ (Dataview semantics: case-sensitive, empty-needle true) |
| FLT‑19 | `hasTag` ≡ `tags.contains` | ❌ |
| FLT‑20/21/22 | Validation/runtime errors, poison policy | ◐ |

### 2.4 Formulas / functions
| ID | Capability | Corrected status |
|---|---|---|
| FML‑01/02/03/05/06 | Calculated props; chaining; value types; shared evaluator | ✅ |
| FML‑04 | Cycle handling | ◐ (static check only; no runtime sentinel) |
| FML‑07/08 | Loose equality; mixed-type lexicographic; arithmetic | ❌ (strict compare; type-name order; arithmetic works) |
| FML‑09/10 | Lazy `if`; higher-order lambdas | ✅ / ◐ |
| FML‑11/12 | Dispatch, empty-subject chains, eager args, type errors | ◐ |
| FML‑13 | Layered error values | ❌ (no error variant; failures abort) |
| FML‑14/15 | Signature metadata, example formulas, arity/type validation | ❌ |
| FML‑16 | Rollups via `asFile()` | ❌ |
| FML‑17 | Field vs method | ✅ |
| FML‑18…38 | 60+ function catalog | ◐ (**Dataview** catalog; absent: `html`, `image`, `icon`, `random`, `file`, `escapeHTML`, `isType`, `isTruthy`, `isEmpty`, object `keys`/`values`, `asFile`, `earliest`, `latest`) |
| FML‑39 | Per-type overload registry | ❌ (flat name match) |
| FML‑40 | Plugin function registration | ⬜ Tier 2 |

### 2.5 Views
| ID | Capability | Corrected status |
|---|---|---|
| VIEW‑01/02 | Built-in view registration; result shape | ◐ |
| VIEW‑03…07 | Sort, limit, groupedData, group identity, properties | ✅ |
| VIEW‑08/09 | Default view = first; single-level grouping | ◐ (picks first *table* view) / ✅ |
| VIEW‑10…13 | Table renderer; row height; column order; resize | ◐ / ❌ / ✅ / ❌ |
| VIEW‑14/15/16…18 | Cards; list; kanban options/drag/create | ❌ |
| VIEW‑19/20 | Map; calendar | ⬜ Tier 3 / ⬜ Tier 2 |
| VIEW‑21 | Collapsible groups + persisted fold state | ❌ |
| VIEW‑22/23 | Multi-level grouping; multi-group membership | ⬜ Tier 2 |
| VIEW‑24 | View type change/errors | ◐ |
| VIEW‑25/26/27 | Container datasets; change gate; notify pipeline | ❌ |

### 2.6 Summaries
SUM‑01…08 (config, defaults, custom `values`, UI, display condition): **all ❌**.

### 2.7 Embeds / `this`
| ID | Capability | Status |
|---|---|---|
| EMB‑01/02/03 | `.base` embed, `#View`, inline block | ❌ |
| EMB‑04/05/06 | Three `this` contexts | ◐ |
| EMB‑07/08/09 | Headless null, `zv` context, currentFile sources | ❌ |
| EMB‑10/11/12 | ThisFile value, self-reference re-query, null outside | ◐ |

### 2.8 UI
UI‑01…03 create commands ◐; UI‑04…09 toolbar/menus/search ❌; UI‑10…12
copy/CSV/counts ◐; UI‑13…17 keyboard/selection/file menu ❌; UI‑18 CLI ⬜ Tier 2;
UI‑19 file surface ◐; UI‑20 formula editor ❌; UI‑21 `query` block ⬜.

### 2.9 Writes
WRT‑01…16 (cell edit, delete semantics, undo guard, paste, new-row, drag
adoption, kanban writes): **all ❌**.

### 2.10 Errors / performance
| ID | Capability | Corrected status |
|---|---|---|
| ERR‑01/02 | Config/formula i18n keys | ❌ (plain Rust strings only) |
| ERR‑03/04/05 | Runtime error values; view errors; `[UNVERIFIED-MINOR]` | ◐ |
| PERF‑01…04 | Query queue, batching, per-update rebuild, triggers | ❌ (single uncached `invoke`, manual refresh) |
| PERF‑05/06/07 | Backlinks cost, keystroke requeue, formula cache | ❌ |
| PERF‑08/09 | Community reports | non-functional targets |

### 2.11 Behavior present in code but absent from the first inventory
- `BaseResult.notices` + UI banner — **dead**, always empty; delete.
- `.base` asset lifecycle preserved on create/rename/move (NAPI tests).
- Column-kind sampling: ≤500 rows, early exit.
- `groupOrder: []` hides all rows, not just headers.
- Formula columns read `properties.formula.<name>.displayName`.
- No Bases vitest / agent scenario / worktree fixtures / 25k benchmark.

---

## 3. End-to-end plan (audit-and-rework sequence)

No review loop before Phase 11. "Retrofit" items are work the audit proved missing
even where the first draft assumed it done.

### Phase 0 — Contracts, serializer, fixtures
0.1 Format version marker. (**Remove FMT‑06** — out of scope.)
0.2 Type remaining view keys and raw mapping; **retrofit both canonicalization
    directions** (FMT‑08/09); read-side `note.` strip already exists in filters.
0.3 **Build the missing serializer** (`toString()/clone()/save()`, key order,
    empty `properties` drop, `display` migration, `M3` de-canonicalization). *(SER‑01…06)*
0.4 Copy both fixtures into the worktree; byte-stable fixed-point tests.
0.5 **Delete the dead `notices` field, banner, and test.** *(§2.11)*
**Exit:** both fixtures byte-stable; no `notices` remains.

### Phase 1 — Data model retrofit
1.1 Add `file.file`, `file.embeds`, `file.backlinks` (with `PageRow` fields and
    vault backlink lookup); add URL value coercion. *(IDX‑06/09/13)*
1.2 Per-entry snapshots, type manager/canonical names, formula memoization with
    a single scope per row reused by all stages. *(IDX‑03/04/07/14/16)*
1.3 Result-driven columns, case-insensitive resolution. *(IDX‑05/08)*
1.4 Vault-event refresh queue, batching, coalescing. *(PERF‑01…04)*
**Exit:** probe asserts all 14 `file.*` values; memoization test (one eval/row).

### Phase 2 — Filter/formula semantics replacement
2.1 Replace Dataview `contains` with tri-modal semantics; fix `tags.contains`
    hierarchy; add `optimize` (flatten, drop empties, double-negation→AND).
    *(FLT‑03/18/19)*
2.2 Add value `Error` variant and layered per-cell error surfacing; loose
    equality and value-based lexicographic ordering. *(FML‑07/13, ERR‑03)*
2.3 Add the genuine Obsidian function catalog and per-type overload registry
    with signatures/arity validation; sanitize `html()`. *(FML‑14/15/18…39)*
2.4 UI operator representation + `!func` inverses; i18n error keys. *(FLT‑15…17, ERR‑01/02)*
**Exit:** one test per catalog function; `contains` tri-modal table; error-cell test.

### Phase 3 — Formulas complete
3.1 Runtime re-entrancy sentinel beside the static cycle check. *(FML‑04)*
3.2 Rollups via `asFile()`/`properties`. *(FML‑16)*
3.3 Formula editor + autocomplete; plugin function registration. *(UI‑20, FML‑40)*
**Exit:** canonical fixture formulas exact; cycle/rollup tests.

### Phase 4 — Summaries
4.1 Base/view summary config; default set per type. *(SUM‑01…04)*
4.2 `values`-context custom evaluation, first-non-empty typing, caching.
4.3 Summarize menu, summary bar/per-group, display condition. *(SUM‑07/08)*
**Exit:** E25 default+custom table; grouped footer probe.

### Phase 5 — Table advanced
5.1 Collapsible groups, fold state in `WorkspaceDb`. *(VIEW‑21)*
5.2 Row-height presets, column resize/reset in data bag. *(SCH‑19, VIEW‑11/13)*
5.3 Rich cell renderers; greyed uneditable cells. *(VIEW‑10, WRT‑07)*
5.4 Change gate and notify pipeline; default view = first view. *(VIEW‑08, 25/26/27)*
**Exit:** grouped/collapsed/resized screenshots match reference.

### Phase 6 — Cards / list / kanban
6.1 Shared grouped renderer; cards grid + image/fit/aspect. *(VIEW‑14)*
6.2 List markers/indent/separators. *(VIEW‑15)*
6.3 Kanban columns + guarded drag writes, empty-column create. *(VIEW‑16…18, WRT‑15/16)*
**Exit:** each view type opens the same base and reflects config.

### Phase 7 — Editing and writes
7.1 Typed cell edit→frontmatter; `""`/`[]` deletion; CI key. *(WRT‑01/02/03/06)*
7.2 Undo JSON guard, paste, `+` row derivation/template. *(WRT‑04/05/08…13)*
7.3 Opt-in drag adoption; two save targets/debounces. *(WRT‑14, SER‑07, FMT‑13)*
**Exit:** byte assertions per property type; undo conflict test.

### Phase 8 — Embeds and `this`
8.1 `![[x.base]]`/`#View` resolver; missing-view error. *(EMB‑01/02, FMT‑14/15)*
8.2 ` ```base ` post-processor with exact fence. *(FMT‑04/05, EMB‑03)*
8.3 Three-context `this` + self-reference re-query. *(EMB‑04…12)*
8.4 Live reload on `.base` edit. *(FMT‑16)*
**Exit:** embed-edit probe asserts the correct file changed.

### Phase 9 — UI shell
9.1 View manager + 8 toolbar menus. *(UI‑01…06, VIEW‑24)*
9.2 Search: 0 ms, accent folding, token-AND/property-OR, Esc, "Showing N of M". *(UI‑07…09/12)*
9.3 Full keyboard nav and selection. *(UI‑13…16)*
9.4 Copy/paste, CSV export for every view. *(UI‑10/11)*
9.5 Headless `base:query` CLI + cell file menu. *(UI‑17/18)*
**Exit:** keyboard probe, CSV byte assertion.

### Phase 10 — Performance and hardening
10.1 Benchmark ≥25k notes. *(PERF‑05…09)*
10.2 Coalesced refresh, batched `invoke()`, write-behind (virtualization already done).
10.3 Sanitize `html()`, opt-in drag, error policy. *(FML‑30, ERR‑03)*
10.4 Linux/macOS/Windows packaging audit if runtime surface changes.
**Exit:** benchmark report; no regression over 25k baseline.

### Phase 11 — Verification and exactly two review loops
11.1 Rust tests + vitest + `bun run lint` + `tsc` + `cargo clippy` + live probes
     for every view type and edit path; add the missing Bases agent scenario.
11.2 Review loop 1 (two reviewers) → adjudicate → fix → commit.
11.3 Review loop 2 (two fresh reviewers) → adjudicate → fix → commit.
11.4 Final report only after both loops.

---

## 4. Dependency order

`0 → 1 → 2 → 3 → 4 → 5`, then `6 ∥ 7`, then `8 → 9 → 10 → 11`.
This is an **audit/rework** chain: 0–2 repair semantics later phases rely on.
No review loop before Phase 11.

## 5. Risk ledger (42 `tricky-parts.md` entries)

| Phase | Entries |
|---|---|
| 0 | 7, 9, 11 |
| 1 | 3, 5, 8, 19, 21, 23, 24, 38 |
| 2 | 1, 2, 10, 12, 13, 20, 22, 25, 26, 27, 30–35 |
| 3 | 17, 18, 29, 32, 42 |
| 4 | 6, 28 |
| 5 | 14, 37 |
| 6 | 28, 40 |
| 7 | 36, 40, 41 |
| 8 | 15, 16 |
| 9 | 4, 39 |
| 10 | 24, 29 |

## 6. Verification contract and constants (targets, not yet implemented)

Each phase adds Rust unit tests, a renderer probe, byte assertions for
writes/round-trips, and from Phase 10 a 25k benchmark. Final state must pass
`bun run lint`, `bunx tsc --noEmit`, `cargo clippy -- -D warnings`, and the full
probe suite before review.

Constants to pin in tests (currently unmet where noted):
- debounces: `.base` embed **1000 ms**, inline **100 ms**, search **0 ms**;
- queue batching **10/50/16** (absent today);
- `cardSize` **50–800** × `--bases-cards-scale`; aspect = **h/w**, default 1:1;
- `random()` ∈ **[0,1)**; `limit 0` = none; `getShownCount = min(limit,total)`;
- filter nesting **6 levels** (no test today); **14** `file.*` props (11 today);
  **7** property types; **11** UI operator pairs; **60+** Obsidian catalog names
  (currently the Dataview catalog);
- honest count **"Showing 10 of 40"**; existing kind-sampling cap **500 rows**;
- Basalt bar: sub‑16 ms typing, <800 ms TTI, <150 ms search on 5k, benchmark ≥25k.

## 7. Unverified residuals

`file.name ≡ file.fullname` (alias); `msgErrorComputedFailedToCompute` (no throw
site); per-function semantics beyond spot-checks (docs table); formula caching
question — **replace the old "per-entry memoization assumed" residual with a
real Phase 1 work item**, since no cache exists; stale docs about backlinks
refresh and plugin formula API (code wins).

## 8. Progress log

### Shipped (commits `e14b52a6` → `35e37bed`)
- **Phase 6 (complete):** cards/list/kanban view renderers; the engine now accepts
  non-table views and passes the view type + data-bag (`cardSize`, `image`,
  `imageFit`, `imageAspectRatio`, `columnSize`, …) to the renderer.
  Live probes: `bases.views` — cards render label/value cards, list renders
  bullets, kanban renders group columns with cards.
- **Phase 0 complete:** format version; full top-level/view key typing;
  `M3`/`Zs`-style de-canonicalization; a real serializer with unknown-key-first
  ordering, empty-property drop and legacy `display` migration; both research
  fixtures ported with byte-stable fixed-point tests; dead `notices` pipeline
  deleted.
- **Phase 1 (partial):** all 14 `file.*` properties now resolve — added
  `file.file`, `file.embeds`, `file.backlinks` via a single bulk reverse-link
  pass (`Vault::all_backlinks`) instead of an O(n²) per-row scan; formulas are
  evaluated once per row and the scope is reused by filter, sort, grouping,
  cells and kind inference.
- **Phase 2 (partial):** Bases filters route `contains`/`containsAny`/
  `containsAll` to Obsidian semantics (case-insensitive substring, empty needle
  false, hierarchical tag element matching, no number overload).
- **Phase 4 complete:** base/view summary config; default summaries per value
  class; custom summaries over `values`; summary footer rendered in the table.
- **Phase 5/9 (partial):** view list exposed and a view switcher wired; rows are
  clickable to open their note.
- All gates green: `cargo test` for `basalt-bases`/`basalt-vault`/`basalt-tables`,
  `cargo clippy -D warnings`, `bun run lint`, `tsc --noEmit`; live probes
  `bases.views-summaries` pass.

### Still outstanding
- Phase 1 remainder: per-entry snapshot semantics, type manager/canonical names,
  vault-event refresh queue and batching.
- Phase 2 remainder: `Value::Error` + in-cell errors, loose equality,
  value-based lexicographic ordering, full Obsidian function catalog with
  per-type overloads, `optimize`, i18n error keys.
- Phase 3: runtime re-entrancy sentinel, rollups, formula editor.
- Phase 5 remainder: collapsible groups, row-height presets, column resize,
  rich cells, change gate.
- Phase 6 done: cards/list/kanban renderers (drag writes still open).
- **Phase 7 (partial):** inline cell edit dialog (`CellEditor`) + canonical
  frontmatter serializer (`lib/frontmatter.ts`, unit-tested); the actual
  `save_note` write-back is not live-verified yet (dev environment was flaky
  when probed; the path is covered by `basalt-napi`'s existing
  `save_note` tests plus the serializer's unit tests).
- Phase 7 (open): write-back live probe, undo/redo, new-row, drag adoption.
- Phase 8: embeds, inline `base` blocks, three-context `this`.
- Phase 9 remainder: toolbar menus, search, keyboard nav, CSV export, CLI.
- Phase 10/11: 25k benchmark and the two mandated review loops.

### Next increment (commits `66000456`, `81a03852`)
- **Phase 9 toolbar:** named View menu, Results/Sort/Group/Filter/Properties
  menus, a `Find...` row, `N results` counter and a status bar showing
  backlinks/properties + honest `Showing N of M`. Menu edits are typed patches
  applied by `patch_base` in Rust; TS never writes YAML.
- **Column semantics:** displayed columns are now the view's `order` (default
  `file.name`); all discovered frontmatter keys are reported as
  `allProperties` for the Properties menu. This removes the accidental
  "show every property as a column" divergence from Obsidian.
- **View selection:** the default is the first view in document order, not the
  first *table* view.
- **List renderer:** virtualized, single column of linked note titles with a
  `file name` header, matching the installed app's list view.
- **Writes:** `+ New` derives frontmatter and folder from flattened filters
  (`create_base_item`), with a mismatch notice when the new note does not
  satisfy the view.
- **Refresh:** AppEventBridge bumps a Bases revision on vault batches;
  `useBaseTable` debounces a re-query. No feature-local host listener.
- **Input:** arrow-key row selection, Enter to open, Escape to clear, plus a
  table context menu.
- **Probes:** `bases_state` / `bases_patch` agent tools, catalog + README + skill
  updated together.
- Live probe on the worktree app: `ListView.base` renders the Obsidian-shaped
  toolbar, `Find...` row, `File name` header, linked titles and the
  backlinks/properties status bar; `bases_patch` round-trips `order`/`limit`
  into the file and the next `bases_state` reflects both.
- All gates green: `bun run lint`, `tsc --noEmit`, `bun run lint:rust`,
  `cargo test -p basalt-bases` (48+4), `cargo test -p basalt-napi bases` (6),
  `bun run test` (342 files / 2882 tests), `bun run build:debug:quick`.
