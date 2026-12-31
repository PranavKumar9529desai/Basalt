# Rust Conventions

> Extracted from CONVENTIONS.md §11–§12 (2026-09-14). §11: native command boundary (crates/basalt-napi/); §12: domain crates (crates/). Full rationale: ADR-023.

> Current system ownership/lifecycle and Rust↔TS contract map:
> [`ARCHITECTURE.md`](../../ARCHITECTURE.md) §1/§8/§9. This file is the Rust coding
> convention detail; when code and a stale sentence disagree, code + the
> architecture map win until corrected here.

The native engine lives in `crates/basalt-napi/` (`src/lib.rs` for the `#[napi]`
exports, `src/commands/` for the command router and handlers, `src/core/` for
shared infrastructure, `src/error.rs` for the command error type). Domain crates under `crates/` (`basalt-types`, `basalt-parser`,
`basalt-graph`, `basalt-vault`, `basalt-tables`, `basalt-bases`,
`basalt-folder-view`, `basalt-mutate`, `basalt-task`, `basalt-search`,
`basalt-canvas`, `basalt-drawing`, `basalt-kanban`, `basalt-calendar`,
`basalt-doc-text`, `basalt-media`, `basalt-paste`, `basalt-onboarding`) hold the
host-free engines and format logic; `basalt-vault` (redb/watcher) and
`basalt-search` (Tantivy) own persistence/search I/O even though they are
host-free libraries. `crates/basalt-wasm/frontmatter-wasm` is the remaining
frontmatter WASM artifact; graph layout is native core session work (ADR-0148).
The WASM plugin host + SDK live in `apps/plugins/host` and `apps/plugins/sdk`
(`wit/plugin.wit` is the shared contract). These rules keep the boundary between
the layers explicit and consistent.

### 11.1 Where thiserror goes

- **Domain crates** own a `thiserror` enum per fallible concern — e.g.
  `basalt_parser::ParseError`, `basalt_types::path_utils::PathError`. These are
  rich, matchable types with `#[error("...")]` `Display` impls (thiserror).
- **The command layer** collapses every failure into ONE enum,
  `AppError` (`src/error.rs`), with an `AppResult<T>` alias. Commands return
  `AppResult<T>` — never bare `Result<T, String>`.
- `AppError` implements `From` for its inputs (`String`, `&str`,
  `io::Error`, and the domain enums it wraps) so `?` auto-converts at the
  boundary. Add a `From<MyDomainError>` impl when you wrap a new crate error.

### 11.2 Error-variant granularity

Match the failure, not the message. Pick the most specific `AppError` variant:

- `NoVault` — no vault configured/opened
- `LockPoisoned(&'static str)` — an app-owned `RwLock`/`Mutex` poisoned; carry
  the mutex name (e.g. `AppError::LockPoisoned("vault")`), never `.unwrap()`
- `InvalidVaultPath(io::Error)` — vault root could not be canonicalized
- `Validation(String)` — a path/name/value failed validation (also wraps
  `basalt_types::path_utils::PathError`)
- `Query(String)` / `Search(String)` — DQL / search failed (also wrap
  `basalt_parser::ParseError`)
- `Io(String)` — a filesystem operation failed
- `Other(String)` — any remaining operational failure (last resort)

Do not reach for `Other` when a specific variant exists, and never thread a raw
`"lock poisoned".to_string()` through `From<String>` — that erases the variant.

### 11.3 Wire contract

The primary direct-port transport uses the coded envelope
`{ ok: true, value } | { ok: false, error: { code, message } }`, where `code` is
the generated `ErrorCode` from `basalt-types` (including `Conflict`,
`Superseded`, `StaleGeneration`, plugin/workspace codes, etc.). Legacy `invoke`
is the string-error compatibility path (`AppError` serializes to its `Display`
string); do not add new string-erased errors or bypass the coded envelope.
Typed matching is internal where possible; error variants stay granular per §11.2.

### 11.4 Service-method naming over raw state access

Commands read the vault through intent-revealing `Vault` methods (`crates/
basalt-vault/src/vault.rs`), never by reaching into private internals
(`vault.metadata`, `vault.arena.*`). The public query surface includes methods
such as:

- `note_paths()` — all cached document paths
- `paths_under(prefix)` — a folder plus its descendants (delete/move/rename)
- `note_count()`, `backlinks_for(path)`, `all_tags()`, `metadata(path)`,
  `notes()`

Rules that follow from this:

- 🚫 No direct iteration of `Vault` metadata/arena internals inside `commands/`
  — that coupling is exactly the smell this rule kills.
- ✅ `basalt-graph`-internal logic and tests asserting graph state may use its
  own internals; `commands/` and ordinary `Vault` users must use query methods.
- If a query recurs in two or more commands, hoist it into a `Vault` method
  with a name describing the INTENT (what it answers), not the mechanism.

### 11.5 crates/basalt-napi module layout

- `commands/*.rs` — one file per concern (notes, folders, assets, files, vault,
  boot, query, search, settings, …). Every command is reachable through the
  single router (`commands/router.rs::{route_invoke, route_invoke_binary}`) and
  stays a thin wrapper; heavy logic lives in a `*_impl` sibling so it is
  unit-testable without a `State`.
- `core/` — shared application infrastructure (`app_state`, `cache`, `config`,
  `watcher`, `workspace`). Re-exported at the crate root (`pub use core::*`) so
  established `crate::cache` paths stay stable.
- `error.rs` — `AppError` + `AppResult` only.
- Testable helpers that don't need `State` take `&AppState` (or plain
  arguments), letting tests drive them with a real temp vault.

### 11.6 The Canonical Write Choke-Point Contract (`core::write_lane` / `core::write_choke`)

Every backend write operation touching notes or assets on disk (commands, background workers, or plugin port adapters) MUST follow the atomic write choke-point contract. For document/content saves, the canonical path is `core::write_lane` (`WriteState::commit` / `commit_batch`), which owns sorted per-path locks, one read/CAS/prepare pass, atomic temp write, rollback, and the ordered tail (`Vault`, `VaultDb` transaction, search, recovery, body-cache/body-revision, Base notification). See [`ARCHITECTURE.md`](../../ARCHITECTURE.md) §8 and ADR-0140/ADR-0143.

1. **Register marker BEFORE disk I/O**: `register_self_writes_on(&st.self_writes, paths)` so the filesystem watcher ignores the change and doesn't emit redundant external change events.
2. **Write to disk**: perform the filesystem modification (or atomic rename/delete) through the canonical lane/choke path.
3. **Update in-memory state**: update `Vault` and `SearchState` directly (`index_upsert_on`, `index_remove_on`), plus the persisted tail as required.
4. **Rollback on failure**: if disk write fails, immediately remove the self-write marker (`rollback_self_write_on`).

**Owned handle reuse:** Commands running inside `spawn_blocking` MUST use `crate::core::write_choke::WriteState::from_state(&state)` to carry the required `Arc` handles (`vault`, `search`, `self_writes`) before entering the lane. 🚫 NEVER create ad-hoc mirror structs (such as `TaskWriteState`, `DrawingWriteState`).
These rules apply to all domain crates under `crates/` (`basalt-*`). They exist
to keep files readable, errors honest, and hot paths fast. Full rationale in
[ADR-023](../adr/performance/0023-rust-quality.md).

### 11.7 Vault Change Publisher (ADR-0139 §2.6, ADR-0140)

`Vault` reports one `VaultChange` per committed mutation through its injected
`ChangeSink`. The host `ChangePublisher` coalesces app and external changes
over a short window and emits a single `vault://batch-file-changed`
`VaultChangeBatch` carrying `{ generation, revision, origin, changes, flags }`.

The renderer has exactly one ingress for that batch:
`shared/app/eventIngress.ts` (`AppEventBridge` no longer exists). It fences
by generation/revision/epoch, records drops (`vault:event-dropped`), and
re-emits the typed `AppEventMap` topics that visible views pull from; it owns
no per-family owner stores.

- Report the delta where the mutation happens; emit only in the host
  (`basalt-vault` stays host-free).
- Bulk loaders and external watcher applies suspend app-origin recording with
  the RAII `suspend_app()` guard; the guard re-enables it even on panic.
- The publisher drops a batch when its session token is stale, so a flush from
  the vault just left can never reach the new session.
- The revision is assigned where the batch is emitted — never earlier — so two
  concurrent batches cannot deliver out of order.
- `vault://batch-file-changed` is the single topic for both origins; the
  renderer publishes one revisioned `vault:changed` batch and views decide
  relevance from its changes. ADR-063 self-write suppression is untouched.
- Writes go through the write choke-point (§11.6) so a save stamps the file
  and the watcher does not re-report it as external.

### 12.1 File & function budgets

God modules are the #1 maintainability failure we hit. Enforce hard budgets:

| Unit         | Soft limit  | Smell threshold (must split)                 |
| ------------ | ----------- | -------------------------------------------- |
| File         | ≤ 450 loc   | 500+ loc                                     |
| Function     | ≤ 40 loc    | 90+ loc, deep nesting, 2+ abstraction levels |
| `impl` block | one concern | mixed unrelated behavior                     |
| Match arm    | a few lines | mini-program inside each arm                 |

Split a file when: nesting deepens, control flow is hard to scan, a function
both decides policy and performs mechanics, or variable lifetimes get long.

- Prefer the **modern `foo.rs` + `foo/`** module layout over `mod.rs` (avoids
  many `mod.rs` files).
- `lib.rs` is **small and intentional** — `pub mod` + `pub use` re-exports only;
  internals stay private or `pub(crate)`.
- **`pub(crate)` over bare `pub`** for internal helpers — shrink the public
  surface, let the compiler enforce it.

### 12.2 Error handling

Already covered in §11 (thiserror per crate, `anyhow` at the app boundary).
Additions for library code:

- **Never** return `Result<T, String>`.
- **No silent degradation** in library code: ban `.unwrap_or_default()` /
  `.ok()` / `let _ = result` that swallows a real failure in library crates.
  Return a typed error or `tracing::warn!` at minimum.
- **Panics are a bug or a provable invariant.** `expect("reason")`, never bare
  `unwrap()`, and never on user-controllable state (e.g. a group that a future
  code path could create empty).
- Add `#[must_use]` on public fallible/`Result`/`Option` returns and key value
  types.

### 12.3 Newtypes & the type system

- Make important domain scalars **newtypes**, not aliases: `NodeId` is
  `pub struct NodeId(u32)`, never `pub type NodeId = u32`. A bare alias means
  any `u32` is accepted where the domain type is expected.
- Encode invariants in types: a validated `new()`/`try_new()` constructor so
  empty/invalid states are unrepresentable (e.g. `FieldRef` → guaranteed
  non-empty).
- Replace `String` closed-sets with serialized **enums** (e.g.
  `QueryColumn.type_` is `Text|Number|Date|Checkbox|Link|List`, not `String`).
- Keep public enums that grow `#[non_exhaustive]` so downstream `match`es are
  forced to handle new variants.
- **Borrow-by-default APIs**: take `&str`/`&[T]`, return `&str`/`Cow<'_, str>`
  where ownership isn't required; reserve `String` for long-lived storage.

### 12.4 Macros — judicious, not clever

- **Function/generic first**, then `macro_rules!`, then (rarely) proc macros.
- Prefer `macro_rules!` over custom proc macros — no `syn`/`quote`/build cost.
- Keep expansions small, Rust-shaped, and free of nonlocal control flow and
  repeated-expansion side effects.
- Use macros only for syntax a function can't produce (an enum↔string mapping
  that must stay in sync with the data type is a good candidate).

### 12.5 Performance

The expensive line rarely looks expensive — it's a `format!`, `to_string()`,
or `.clone()` **inside a loop**. Measure before optimizing (Criterion at both
5k **and 25k** fixtures; `cargo flamegraph` to confirm the target is hot).

- **Reuse / pre-size collections**: `with_capacity`, `.clear()` reuse, scratch
  buffers as struct fields instead of fresh `Vec`s per call/frame.
- **Zero-copy / borrow** in hot paths: return `&str`/`Cow`, use
  `eq_ignore_ascii_case` instead of `to_lowercase()`, avoid double
  `to_string()`.
- **Algorithmic before micro**: prefer O(N) / O(log n) over quadratic
  (HashMap-indexed grouping, `partition_point` over linear `.position()`).
- **Keep telemetry off the hot path**; don't build strings on the success path.

### 12.6 DRY — no duplicate knowledge

One source of truth per concept; when the same logic lives in two places it
diverges:

- **One typed-value model** — `TypedValue` is the single cell-value type; never
  define a parallel value enum.
- **One converter** per domain (YAML → typed lives once, in `basalt-types`).
- **One date classifier**, **one frontmatter-fence detector**, **one
  `stem_from_path`**, **one wikilink scanner** — shared helpers, never copy-paste.
- If two functions become character-identical except a field or arg, extract a
  helper parameterized by that difference.

### 12.7 Lint / tooling hygiene

- `cargo fmt --all` on every commit.
- Keep `clippy.toml` at the workspace root with committed thresholds
  (`cognitive-complexity-threshold`, `too-many-arguments-threshold`,
  `type-complexity-threshold`).
- CI runs clippy with `-D warnings`. Enable `clippy::perf` (unnecessary
  allocs/clones) and the `cognitive-complexity` lint deliberately; do **not**
  blanket-enable all of `pedantic`.

### 12.8 Cross-crate shared utilities

Before writing a new utility function, **search all crates** for an existing
implementation (`grep -r "fn <name>" crates/`). If one exists in the wrong
crate, **move it** rather than writing a second copy.

Shared utilities that cross crate boundaries go in the **leaf crate** both
callers depend on — almost always `basalt-types`. This keeps the dependency
arrow pointing downward (`basalt-types` → heavier crates, never the reverse).

Canonical locations for known shared utilities:

| Utility                                                                                       | Canonical location           | Why                                                                          |
| --------------------------------------------------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------- |
| `stem_of(path) → Option<&str>`                                                                | `basalt-types`               | Used by vault, search, tables                                                |
| `stem_lower(path) → Option<String>`                                                           | `basalt-types`               | Used by vault, search                                                        |
| `mtime_secs(path) → Option<u64>`                                                              | `basalt-types`               | Used by vault, search                                                        |
| `is_md_path(path) → bool`                                                                     | `basalt-types`               | Used by vault (5 places), search                                             |
| `is_canvas_path(path) → bool`                                                                 | `basalt-types`               | Used by vault (3 places), search                                             |
| `is_drawing_path(path) → bool`                                                                | `basalt-types`               | Drawing/excalidraw path detector                                             |
| `is_kanban_path(path) → bool`                                                                 | `basalt-types`               | Kanban board path detector                                                   |
| `is_calendar_path(path) → bool`                                                               | `basalt-types`               | Calendar note path detector                                                  |
| `is_note_path(path) → bool`                                                                   | `basalt-types`               | Union of all note types                                                      |
| Tag charset + identity (`is_tag_name_byte`, `tag_name_after_hash`, `is_pseudo_tag`, `TagKey`) | `basalt-types::tag`          | Shared by the note scanner, the task parser, and rename validation (ADR-108) |
| Frontmatter fence bounds                                                                      | `basalt-parser::frontmatter` | One detector, consumed by all                                                |
| Wikilink `[[…]]` scanner                                                                      | `basalt-parser`              | One grammar, all consumers import                                            |
| TypedValue comparison                                                                         | `basalt-types::value`        | Type owns its operations (§12.9)                                             |
| `AssetInfo`, `FileType` (the model)                                                           | `basalt-types::asset`        | Asset shape is a wire contract (vault, app, plugin host)                     |
| `infer_file_type`/`infer_mime_type`                                                           | `basalt-vault::asset_index`  | Classification is engine policy; one consumer (§12.9.1)                      |
| `by_type` placement folders                                                                   | `basalt-vault::attachment`   | Obsidian placement policy, not a property of the enum                        |
| `compute_md5`                                                                                 | `basalt-vault::asset_index`  | Content hashing is I/O-adjacent engine work                                  |

**Rule:** if a utility appears in 2+ crates, it belongs in `basalt-types`
(or `basalt-parser` for parsing-specific utilities). Create it there first.

### 12.9 Type owns its operations

The crate that **defines** a type owns its comparison, ordering, formatting,
and core operations. A type's operations must not live in a heavier crate
that the type's consumers would then have to depend on.

```
// ❌ WRONG — compare_typed in basalt-tables (pulls in vault, parser, graph)
// Any crate wanting TypedValue comparison must depend on the full tables chain

// ✅ CORRECT — compare_typed in basalt-types (right next to TypedValue)
// basalt-types/src/value/mod.rs
pub fn compare_typed(a: &TypedValue, b: &TypedValue) -> Ordering { }
```

If an operation on a type needs a new dependency (e.g. `chrono` for date
comparison), the dependency goes where the type is — not where the first
caller happens to be.

**Derive `Default` on multi-field data structs:** Types with many fields (e.g. `TaskData`) MUST derive `Default` (providing `#[default]` on inner status/priority enums), allowing production and test construction to use `..Default::default()` rather than repeating 15+ unchanged fields at every construction site.

### 12.9.1 Data in the leaf crate, derivation in the engine

A type moves to `basalt-types` when **all three** hold:

1. **Two or more crates need it and neither should depend on the other.** If crate
   A already depends on crate B, moving the type buys nothing.
2. **It is a wire or persistence contract** — webview IPC, `redb`, plugin WIT —
   so its shape needs exactly one version gate.
3. **It is inert** — data and enums only. If moving it forces `basalt-types` to
   depend on anything, it does not move.

It stays local when it is the **pair of a parser or engine in that crate**.
Splitting a schema from its parser means every schema tweak touches two crates.

**Split shape from derivation.** The shape goes to `basalt-types`; the functions
that _produce_ it stay in the engine that owns the rules:

```
// ✅ CORRECT — shape in the leaf crate, policy next to the engine
// basalt-types/src/asset.rs
pub struct AssetInfo { pub path: String, pub file_type: FileType, … }
pub enum FileType { Image, Video, Audio, Document, Other }
impl FileType { pub fn as_str(&self) -> &'static str { … } }   // formatting = the type's job

// basalt-vault/src/asset_index/file_type.rs
pub fn infer_file_type(name: &str) -> FileType { … }           // classification = engine rules
// basalt-vault/src/attachment/naming.rs
fn type_dir(ext: &str) -> &'static str { … }                   // placement = attachment policy
```

Do **not** put enforcement/policy helpers on the shared type just because they
read nicely as methods (`FileType::dir_name()` moved _out_ for this reason —
`by_type` folders are Obsidian attachment policy, not a property of the enum).

**Corollary — no deep-path imports of contract types.** A type that crosses a
crate or IPC boundary is reachable from its crate root, and callers use that
root (`basalt_types::AssetInfo`), never an internal module path
(`basalt_vault::asset_index::AssetInfo`). If a contract type is only reachable
by deep path, the barrel is wrong — fix the barrel, do not teach the path.

### 12.10 Error Display conventions

All `#[error("...")]` messages in `thiserror` enums:

- **Lowercase**, no trailing period: `#[error("vault not opened")]` ✅
  `#[error("Vault not opened.")]` ❌
- **No double-prefixing**: if wrapping an error that self-describes, use
  `{0}` or `{self.0}` — don't add a category prefix. `ParseError` already
  says "parse error" in its message; `DqlError` must not add another layer.
  `#[error("DQL: {0}")]` ✅ `#[error("parse error: {0}")]` ❌
- **One IO wrapper variant** per error type unless the variants carry distinct
  context that callers need to match on. Three separate `Io(CreateDir)`,
  `Io(WriteFile)`, `Io(Rename)` variants that all wrap `std::io::Error` with
  only a different string should be collapsed into one
  `Io(#[from] std::io::Error)` or `Io(String)` with context.
- `PartialEq` on error types only when needed for test assertions — don't
  derive it by rote.

### 12.11 Dependency direction for utilities

Dependency arrows in `crates/` flow **downward only**:

```
apps/plugins/{host,sdk} (WIT contract)     basalt-napi (host/router/app state)
                                      ↑
basalt-mutate, basalt-tables, basalt-bases, basalt-folder-view,
basalt-onboarding, basalt-paste, basalt-media, basalt-search, basalt-vault
                                      ↑
basalt-parser, basalt-graph, basalt-drawing, basalt-canvas, basalt-kanban,
basalt-calendar, basalt-doc-text
                                      ↑
basalt-types (leaf — no internal deps)
```

`basalt-vault` sits above the format crates because `classify_document` composes
their markers (`is_drawing_content`, `is_kanban_content`, `is_calendar_content`);
each marker stays in its owning crate (§12.9), and the arrow never points back up.
`basalt-vault`/`basalt-search` are host-free libraries, not pure-compute: they
own redb/Tantivy/watcher I/O. Frontmatter WASM is a separate compiled artifact
(`crates/basalt-wasm/frontmatter-wasm`); graph layout runs in the native core
session (ADR-0148), not an upper WASM layer.

**Rule:** shared utilities always flow with the dependency arrow. A utility
in `basalt-tables` cannot be used by `basalt-parser` (that would be a cycle).
A utility in `basalt-types` can be used by everyone.

If a utility is needed by two crates at the same depth (e.g. vault + search),
it must live one level down from both (i.e. `basalt-types` or `basalt-parser`).
Never put shared logic in a peer crate and have the other peer depend on it.

### 12.12 Pre-implementation checklist for new Rust code

Before writing new utility code in any `crates/` crate:

1. **Search first**: `grep -r "fn <utility_name>" crates/` — does it already
   exist in another crate?
2. **If yes → import it.** If it's in the wrong crate, move it (§12.8/§12.9
   pattern) rather than writing a copy.
3. **If no → put it in the leaf crate** both callers depend on (`basalt-types`
   for path/collection utilities, `basalt-parser` for parsing utilities).
4. **Crosses a crate or IPC boundary?** Put the _shape_ in `basalt-types` and
   keep the derivation in the owning engine (§12.9.1). Never expose a contract
   type only through an internal module path.
5. **After writing:** run `cargo clippy --workspace --all-targets -- -D warnings
&& cargo test --workspace` before committing.
6. **Error messages:** lowercase, no double-prefix, no trailing period (§12.10).

## Local Forge cache

On this machine `BASALT_CARGO=forge` may select Forge as the local Cargo wrapper and shared build store. Prefer the repository gates (`bun run lint:rust`, `bun run test:bounded`) or `"$BASALT_CARGO" <cargo args>`; CI and release/WASM verification stay on stock Cargo.

`BASALT_CARGO` is one executable name. Do not set it to `forge +1.101.0 ...`; the bounded test runner passes it as a single argv element.

Forge replaces sccache for Forge invocations and shares compiled units across checkouts. It automatically seeds a linked worktree's missing profile from the main checkout, so never copy, symlink, or `rsync` `target/` between worktrees. If automatic seeding does not start, run `forge worktree seed <main-checkout>` from the new worktree.
