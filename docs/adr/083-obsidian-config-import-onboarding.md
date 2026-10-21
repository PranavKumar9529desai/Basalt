# ADR-083: Obsidian Configuration Import — Rust-Owned, Background Onboarding from `.obsidian`

**Decision (TL;DR):** A new pure crate `crates/basalt-onboarding` translates an existing vault's `.obsidian/` configuration into a **plan**; four thin Tauri commands in `apps/tauri/src-tauri/src/commands/onboarding.rs` read the files, apply the plan in **one** `AppConfig` write, and persist the per-vault dismissal in `WorkspaceDb`. Detection and translation run **only after the vault settles** (stage `ready`, and indexing complete when indexing ran) — nothing is added to the boot path. The result surfaces as one actionable toast: **Apply** / **Not now**, with a per-vault *"Don't ask again"* checkbox. No pre-apply wizard. `.obsidian/` is never written; notes are never moved or renamed.

**Status:** Accepted (2026-10-21).
**Date:** 2026-10-21
**Extends:** ADR-029 (core plugins), ADR-030 (settings registry), ADR-038 (two-tier boot), ADR-054 (boot-stage readiness), ADR-056 (WorkspaceDb), ADR-057 (vault-relative identity), ADR-067 (in-memory config cache), ADR-082 (path/OS seams)
**Sources:** Obsidian (`.obsidian/` config layout, `attachmentFolderPath` conventions, moment-style date formats), VS Code (one-time import prompt that never blocks startup)

---

## 1. Context

Basalt natively implements most of what an Obsidian user's configuration describes: attachments and link formatting, editor behavior, daily/periodic notes, templates, calendar, kanban, canvas, drawing, graph, tasks, and themes (including bundled `obsidian-*` ports). A user arriving with an existing vault therefore starts from Basalt defaults that contradict choices they made years ago.

Three facts in the existing codebase decide the shape of this feature:

1. **Configuration persistence is Rust.** `AppState.config: RwLock<AppConfig>` (`core/app_state.rs`, ADR-067) is the in-memory authority; `core/config.rs::AppConfig` holds `settings: HashMap<String, serde_json::Value>` and `save_config()` rewrites the whole file. `theme_from_disk()` reads it before the window exists.
2. **The frontend never persists keys it did not change.** `set_setting` (`commands/settings.rs`) only *inserts* written keys, and `initSettings` merges the backend map over TS `DEFAULTS`. Therefore **a key absent from `config.settings` is at the Basalt default** — the import needs no defaults table in Rust.
3. **Obsidian compatibility already exists per format, not per config.** `commands/bookmarks.rs::load_bookmarks` reads `.obsidian/bookmarks.json` live (with normalization and a `.basalt/bookmarks.json` fallback); canvas, kanban, drawing, and calendar notes are read in place in Obsidian-compatible formats. Configuration import must not duplicate those paths.

Counter-fact, which rejects the obvious cheap implementation: applying N settings through `set_setting` costs N full `AppConfig` clones plus N whole-file writes. A ~40-key import cannot be done from TS without either a new batch command or unacceptable I/O.

Boot is also sacred: <800 ms TTI. No modal, no eager parsing, no waiting on the import for first paint or index readiness.

## 2. Decision

### 2.1 Ownership: Rust computes and applies; TS asks and shows

- **`crates/basalt-onboarding`** — pure engine. No Tauri types, no `AppState`, no filesystem access. Input: a capped byte map of the handful of `.obsidian/` files. Output: a plan. This is the `basalt-calendar` / `basalt-kanban` house pattern: a self-contained crate that owns one format's semantics.
- **`apps/tauri/src-tauri/src/commands/onboarding.rs`** — the only seam that reads the vault, touches `AppState.config`, or writes `WorkspaceDb`. Every command is a thin wrapper over a `*_impl(&AppState, …)` that is unit-testable without `State` (rust.md §11.5).
- **`apps/tauri/src/features/onboarding/`** — lifecycle gate, toast, palette commands, summary. Calls `invoke`, holds no vault logic.
- **`shared/`** — the one cross-feature step: merging the returned `applied` map into the settings store (features never import features).

Applying configuration is not markdown work, so `basalt-parser` is not involved: `.obsidian/` is serde_json over kilobyte files. SIMD scanning would be pure ceremony.

### 2.2 File structure — one job per file

```
crates/basalt-onboarding/
├── Cargo.toml                 # serde, serde_json, thiserror only
└── src/
    ├── lib.rs                 # pub mod + pub use only
    ├── files.rs               # OBSIDIAN_FILES list, size caps, entry caps
    ├── types.rs               # ObsidianFiles, Plan, PlanEntry, Outcome, Target
    ├── plan.rs                # plan_import(files, is_default) -> Plan
    └── sources/
        ├── app.rs             # links, new-file location, editor flags
        ├── attachments.rs     # attachmentFolderPath decode (§2.6)
        ├── appearance.rs      # accent, fonts, base size, light/dark
        ├── daily_notes.rs     # folder, format, template
        ├── templates.rs       # folder only
        ├── graph.rs           # filters + colour groups (structured target)
        └── core_plugins.rs    # visibility of natively implemented leaves

apps/tauri/src-tauri/src/commands/
└── onboarding.rs              # read seam + plan/apply/revert/dismiss (+ *_impl, tests)

apps/tauri/src/features/onboarding/
├── components/ObsidianImportToast.tsx   # connected wrapper over the dumb toast
├── hooks/useObsidianImport.ts           # settle gate → plan → toast → apply
└── lib/
    ├── commands.ts                      # palette: import / summary / revert
    ├── summary.ts                       # read-only report rows
    └── types.ts                         # mirrors of the command payloads
```

Engine surface:

```rust
pub struct ObsidianFiles(/* only the keys in OBSIDIAN_FILES, never the directory */);
pub enum Outcome { Apply, Skip(SkipReason), Lossy(&'static str) }
pub enum Target { Setting { key: &'static str, value: Value }, Graph(GraphDefaults) }
pub struct PlanEntry { pub target: Target, pub source: &'static str, pub outcome: Outcome }
pub fn plan_import(files: &ObsidianFiles, is_default: impl Fn(&str) -> bool) -> Plan;
pub const IMPORT_KEYS: &[&str];   // the parity contract (§2.9)
```

`is_default` is injected by the command layer (`|key| !config.settings.contains_key(key)`), so the crate never learns about `AppConfig`. Adding a source = one file under `sources/` + one `OBSIDIAN_FILES` entry; `plan.rs`, the commands, and the toast never grow.

### 2.3 Timing: after settle, pulled by the UI

No background thread and no cached plan — the plan is recomputed on demand and costs microseconds.

1. The frontend already receives `vault::stage` and `vault://indexing-complete`. It invokes `plan_obsidian_import` when stage is `ready` **and** either `BootResult.indexing == false` (cache-loaded, already settled) or `vault://indexing-complete` fired for the current generation.
2. No probe before that point. If `.obsidian/` is absent, the command returns an empty plan after a single `is_dir`.
3. A generation bump (vault switch, ADR-064) invalidates a pending plan: the hook drops it and re-plans for the new root. Dismissal is per vault, so the new vault is evaluated on its own.

Rejected: spawning this from `publish_ready`. It would need a push event plus a cached plan, for work that is a few small reads.

### 2.4 Interaction: one toast, no wizard

- **Apply** — writes the plan, then confirms with counts: applied / skipped / not portable.
- **Not now** — nothing is written. Reachable again from the palette (`onboarding:import-obsidian`); no re-prompt in the same session.
- **Don't ask for this vault again** — persisted immediately, whichever button was pressed. A dismissed vault is never prompted again; the palette command still works.

Dismissal lives in `WorkspaceDb` (`core/workspace.rs`, ADR-056) under one key via the generic `set(key, &Value)`: **no snapshot schema change, no TS mirror change**. The legacy `save_workspace`/`replace` path that rewrites the values table is not invoked from the frontend (workspace state uses the snapshot table), so the key is not clobbered.

The toast is a dumb component in `packages/ui` plus a connected wrapper in the feature — the `indexing-toast` precedent, no new primitive.

### 2.5 Import scope

Everything below is applied only where the current value is the Basalt default (§2.7).

**Tier 1 — v1, direct copy:**

| Obsidian source | Basalt target | Notes |
|---|---|---|
| `newLinkFormat` | `newLinkFormat` | collapse Obsidian-only variants to `wikilink` / `markdown` |
| `alwaysUpdateLinks` | `autoUpdateLinks` | same behaviour |
| `newFileLocation` | `defaultNoteLocation` | `root`/`current`/`folder` → `vault-root`/`same-folder`/`specified-folder` |
| `attachmentFolderPath` | `attachmentFolder` + `attachmentOrganization` | **decode, not copy** (§2.6) |
| `defaultViewMode` | `defaultViewMode` | |
| `readableLineLength`, `strictLineBreaks`, `showLineNumber` | `readableLineLength`, `strictLineBreaks`, `showLineNumbers` | |
| `foldHeading`, `autoPairBrackets`, `tabSize`, `vimMode` | same-named keys | |
| `accentColor`, `baseFontSize` | `accentColor`, `fontSize` | |
| `interfaceFontFamily`, `textFontFamily`, `monospaceFontFamily` | `fontFamily`, `textFontFamily`, `monospaceFontFamily` | |
| `theme` | `theme` | light/dark only; system-follow is Basalt's own policy |
| `daily-notes.json` → `folder`, `format`, `template` | `dailyNotesFolder`, `dailyNoteDateFormat`, `dailyNoteTemplate` | moment tokens are identical in both products |
| `templates.json` → `folder` | `templateFolder` | folder only; Basalt has no template-date-format key |
| `graph.json` → `colorGroups`, `showTags`, `showAttachments`, `hideUnresolved`, `showOrphans`, sizing | graph filters + colour groups | the only non-settings target |
| `core-plugins.json` | visibility of natively implemented leaves | unknown ids ignored |

**Deliberately not in v1, though earlier drafts listed them:**

- **Bookmarks** — `load_bookmarks` already reads `.obsidian/bookmarks.json` at runtime. Importing would duplicate a live compat path.
- **Hotkeys** — overrides persist to `localStorage` (`packages/keybindings/src/keybinding-service.ts`), not Rust config. Rust-side import would invent a second persistence path; command-id mapping is also the lossiest surface in the whole feature. Deferred to a TS-side effort with its own allowlist.
- **Theme port mapping** (`cssTheme` → bundled `obsidian-*`) — Tier 2 below.

**Tier 2 — reserved, NOT in v1 scope.** Documented so a future request has a decided shape, not so it can be half-built. No `sources/` file, no toast row, no summary entry exists for these.

| Feature | Source | What it would map | Why reserved |
|---|---|---|---|
| Bundled Obsidian theme mapping | `appearance.json` → `cssTheme` | exact normalized name → bundled `obsidian-*` port | fuzzy by nature; a wrong guess re-skins the app. Never "closest theme" |
| Periodic notes (weekly/monthly/quarterly/yearly) | `daily-notes.json` / Periodic Notes plugin `data.json` | folder, format, template per period | enabling periods changes which notes get created |
| Kanban board defaults | kanban plugin `data.json` | lane width, date format, new-card placement | boards carry their own settings |
| Dataview defaults | dataview `data.json` | only settings Basalt's native queries honour | no pseudo-DQL porting |
| Excalidraw defaults | excalidraw `data.json` | font, stroke, grid | most of that data is per-drawing |
| Calendar settings | calendar plugin `data.json` | week start, show week numbers | Basalt's calendar defaults sanely |
| Property types | `types.json` | property → type for note properties | needs its own conflict policy |
| CSS snippets | `snippets/*.css` | inventory + "N snippets not portable" | no CSS injection surface exists |
| Hotkey overrides | `hotkeys.json` | keybinding overrides | needs a command-id allowlist and a Rust persistence path |

**Never imported:** `workspace.json` / `workspace-mobile.json` (layout, pane sizes, open tabs), `plugins/*/main.js` and `styles.css`, `community-plugins.json` enable-state, `themes/*/theme.css`, `.trash/`, caches, `sync.json`, `publish.json`, and any `data.json` of a plugin Basalt does not implement.

### 2.6 Attachments are a decode, not a copy

Obsidian stores the folder and the organization scheme in one string:

| `attachmentFolderPath` | `attachmentFolder` | `attachmentOrganization` |
|---|---|---|
| `""` (vault root) | `""` | `vault_root` |
| `"./"` (same folder as note) | `""` | `same_folder` |
| `"./assets"` (subfolder under note's folder) | `assets` | `subfolder` |
| `"assets"` (specified folder) | `assets` | `flat` |

A literal copy puts `"./assets"` into a folder field and silently loses the organization semantic. Values mixing `$currentFolder` with a subfolder that Basalt cannot express apply the folder, fall back to `flat`, and are reported as lossy.

### 2.7 Applying is non-destructive and single-write

- **Only default keys are written.** The predicate is `!config.settings.contains_key(key)` — absent means default, because the frontend merges stored values over `DEFAULTS` and only writes changed keys. A key the user (or a previous import) set is never overwritten; it is counted as a conflict.
- **One write.** The command inserts into `AppState.config` under the write lock, clones the config, then calls `save_config` **outside** the lock (the same discipline as `set_setting`, ADR-067). A 40-key import costs one file write, not forty.
- **Revert is deletion.** Because absent == default, revert removes exactly the recorded keys and the values return to Basalt defaults. No value snapshot is needed.
- **Provenance.** The applied key list is recorded in `WorkspaceDb` (`onboarding.obsidianImport`) with a timestamp. Applied keys clear from the record on revert; the record is what makes "why is my attachment folder `assets`?" answerable.
- **No plan cache.** `apply_obsidian_import` recomputes the plan, so a stale plan cannot be applied. The window between plan and apply is a user click, and recomputation is microseconds.

### 2.8 `.obsidian/` is untrusted input

- Read-only: no file under `.obsidian/` is ever created, modified, or deleted.
- Reads are confined: canonical vault root + `.obsidian/<name>`, each result checked with `ensure_inside_vault` (`commands/common.rs`). `resolve_vault_path` is **not** used — it performs a `.md` extension fallback and is meant for user-supplied note paths.
- Defensive parsing: per-file size cap (1 MiB) and entry caps; unknown keys ignored; wrong types treated as absent. A malformed file degrades that group only — no modal error, no failed import.
- Nothing read is executed, injected as CSS, or echoed as HTML.
- `.obsidian/` is never watched. The import is one-shot; the palette command is the re-run path.

### 2.9 Contract guard and tests

Moving translation to Rust splits one vocabulary across two languages. Guards:

- **Key parity (CI):** a vitest reads `IMPORT_KEYS` from the crate source and asserts the set is a subset of `Object.keys(DEFAULTS)` in `settings-data.ts`. Test-time only, no codegen.
- **Crate unit tests:** fixture JSON per source — every `attachmentFolderPath` row, malformed JSON, oversized file, missing file, unknown keys, Obsidian-only variants collapsing.
- **Command integration tests:** `tempfile` vault with a real `.obsidian/` (pattern: `core/workspace/persistence.rs::tests`) driving `*_impl` with a real `AppState`, asserting: default-only writes, exactly one `save_config`, revert restores defaults, dismissal survives reopen, `.obsidian/` bytes unchanged, symlinked/escaping `.obsidian/` refused.
- **Budgets:** rust.md §12.1 — ≤450 loc per file, one concern per `impl`, `pub(crate)` over `pub`, no `Result<T, String>`, `#[must_use]` on fallible public returns.

## 3. What does NOT change

- **Boot path.** No new stage, no eager parsing, no dependency from first paint or index readiness.
- **The vault.** No note is created, moved, renamed, or rewritten. Changing `attachmentFolder` affects future attachments only.
- **`.obsidian/`.** Byte-identical before and after.
- **`basalt-parser`.** No JSON addition to a markdown/frontmatter/DQL crate.
- **Settings schema.** No new keys; no settings section added for this feature.
- **Write choke-point (ADR-063).** It governs notes and assets; configuration writes go through `config::save_config` and `AppState.config`, as they already do.

## 4. Consequences and risks

- **Cross-language vocabulary drift** is the price of Rust ownership. Mitigated by the parity test and by keeping `IMPORT_KEYS` the single exported list.
- **Absent-key semantics are load-bearing.** If the frontend ever starts persisting default values, the import would skip everything as "conflict". The invariant is asserted by a test on `set_setting`, not just documented.
- **Silent-ish by design.** Nothing is previewed before apply, so a wrong translation is felt later. Mitigations: only defaults are written, revert is one action and exact, the summary attributes every key.
- **Hotkeys and theme ports are not solved.** They are explicitly deferred rather than approximated; the summary must not imply otherwise.
- **One-shot.** Later Obsidian changes require the palette command. Accepted — a watcher reintroduces the coupling this ADR avoids.
- **Tier 2 is a decision ledger, not a backlog.** No speculative `sources/` file, no placeholder toast row, no "coming soon" summary entry.

## 5. Alternatives considered

| Alternative | Why rejected |
|---|---|
| TS-side translation with per-key `set_setting` | N config clones + N whole-file writes, no atomic apply, duplicates the path-safety seam, and `theme_from_disk` lags until the next write. |
| TS translation with a new batch settings command | Moves the same logic to a language without the persistence authority and still needs the crate's pure tests; keeps the vocabulary split without the single-write win. |
| Putting the translation in `basalt-parser` | The crate owns markdown/frontmatter/DQL scanning. `.obsidian/` is JSON; there is no hot path, no AST, no SIMD payoff — only scope pollution. |
| First-run wizard with per-group preview | Stalls the moment the user measures speed and demands ~60 decisions to affect ~8 things. Kept as an opt-in palette command. |
| Apply automatically without the toast | Config is user intent; silently changing link/attachment behaviour is worse than Basalt defaults. |
| Runtime reads of `.obsidian/` instead of copying | Buckles the app to a schema it does not own. The only live reads kept are the ones that already exist (bookmarks, note formats). |
| Generic `plugins/*/data.json` mapping | Unbounded, unversioned, per-plugin semantics. |
| Modal error on malformed config | A partially corrupted shared vault must degrade and report, not interrupt. |
