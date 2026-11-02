# Plan — Obsidian Configuration Import

Status: plan for ADR-083 (revised 2026-10-22). The scope question ADR-083 originally
worked around is now decided: settings are **two-tier**, so the import targets the
tier that owns each key instead of restricting itself to app-level keys.

Target: `feat/obsidian-onboarding`.

This plan exists because the first draft had a scope error, not a detail error: it
imported **vault-scoped** Obsidian settings into **app-scoped** Basalt settings,
and it did not validate imported values against Basalt's own option vocabularies.
ADR-083 now adopts the two-tier settings model; this plan sequences the work so the
tier exists before any vault-scoped key is imported.

---

## 1. The governing fact

Today Basalt stores **every** setting in one global map: `AppConfig.settings`
(`core/config.rs`), written by `set_setting` (`commands/settings.rs`) and read
pre-paint by `theme_from_disk()`. Tier 3 (`.basalt/`) holds **workspace state
only** — `WorkspaceSnapshot { tabs, pinned_commands, tree_expanded_folders,
graph_states, recent_templates, recent_files }` (`crates/basalt-types/src/workspace.rs`)
— with no settings field.

Obsidian's `.obsidian/` config is vault-scoped (including `appearance.json`); only
the vault registry lives above the vault. Importing vault A's `attachmentFolder`
into a global map therefore changes behaviour in vault B, and no per-vault
dismissal can fix that.

**Decision (ADR-083 §2.1):** settings become `DEFAULTS ⊕ app(config.json) ⊕
vault(`WorkspaceDb::vault_settings`)`, with the scope owned by Rust `SettingScope` and
mirrored in TypeScript for the settings UI. Settings do **not** go into `WorkspaceSnapshot` —
`save_workspace_snapshot` takes the whole struct from the frontend and every field is
`#[serde(default)]`, so a snapshot built without them would wipe them on the next tab move.

---

## 2. Work phases

The tier is a prerequisite, not a parallel track: a vault-scoped key has nowhere to
land until it exists.

### Phase A — two-tier settings (prerequisite, ADR-083 §2.1)

Ships independently of the import and is what makes every blocked key importable:

1. `SettingItemSpec.scope: "app" | "vault"` in the ADR-030 registry; declare it for every existing spec.
2. `vault_settings` table in `WorkspaceDb` (`redb`), schema v1 → v2 with an in-place migration that creates the table; typed accessor in `core/vault_settings.rs`; loaded at vault open, cleared on root switch.
3. `initSettings(global, vault)` merges `DEFAULTS ⊕ app ⊕ vault`; `set_setting` routes the write by declared scope.
4. `theme_from_disk()` resolves `last_vault` from `config.json`, then that vault's overlay, else app tier, else `dark`.
5. Settings UI marks vault-scoped rows (a badge is enough) so scope is visible.
6. Tests: merge order, write routing, overlay survives restart, pre-paint theme reads the last vault, `save_workspace_snapshot` never touches the overlay.

Recorded follow-up, deliberately **not** part of this: `save_workspace_snapshot` takes a whole struct from the frontend and every field is `#[serde(default)]`, so any unknown field is silently defaulted on save. Settings are kept out of `WorkspaceSnapshot` for that reason; converting that command to a partial patch is its own change.

### Phase B — import v1 (all scope-declared keys)

Everything in ADR-083 §2.6 — vault-scoped keys included, because Phase A gives them a destination. Value decodes are the interesting part:

| Obsidian source | Value decode | Basalt key (scope) |
|---|---|---|
| `appearance.json` → `theme` | `"obsidian"` → `dark`, `"moonstone"` → `light`, `"system"`/unknown → skip[^schema] | `theme` (app) |
| `appearance.json` → `accentColor` | normalise to `#rrggbb`, reject anything else | `accentColor` (app) |
| `appearance.json` → `baseFontSize` | integer, clamp **12–24** (`specs/appearance.ts`) | `fontSize` (app) |
| `appearance.json` → `*FontFamily` | first family only, must appear in `get_system_fonts()` | `fontFamily` / `textFontFamily` / `monospaceFontFamily` (app) |
| `app.json` → `defaultViewMode` | `"source"` → `live-preview`, `"preview"` → `reading`, else skip[^schema] | `defaultViewMode` (vault) |
| `app.json` → `useMarkdownLinks` | `true` → `markdown`, `false` → `wikilink` | `newLinkFormat` (vault) |
| `app.json` → `readableLineLength`, `strictLineBreaks`, `foldHeading`, `autoPairBrackets`, `vimMode`, `showLineNumber` | booleans (`showLineNumber` → `showLineNumbers`) | same-named keys (vault) |
| `app.json` → `useTab` + `tabSize` | `useTab` → `"tab"`, else number → `"2"`/`"4"`, else skip | `tabSize` (vault, **string** union) |
| `app.json` → `attachmentFolderPath` | decode table (ADR-083 §2.7) | `attachmentFolder` + `attachmentOrganization` (vault) |
| `app.json` → `newFileLocation` | `root`/`current` only; `folder` needs a destination-path setting that does not exist → skip | `defaultNoteLocation` (vault) |
| `daily-notes.json` → `folder`, `format`, `template` | identical moment tokens | daily keys (vault) |
| `templates.json` → `folder` | path | `templateFolder` (vault) |
| `core-plugins.json` | ids Basalt implements | leaf visibility (vault) |

Not imported, with reasons: Obsidian's `newLinkFormat` (path style — Basalt's key is link style), `graph.json` (per-view state written by the frontend), `hotkeys.json` (`localStorage`), bookmarks (`load_bookmarks` already reads them live), `cssTheme` (port matching), plugin `data.json`, `types.json`, snippets.

### Deferred indefinitely

Hotkeys, theme ports, plugin `data.json` for kanban/dataview/excalidraw/calendar, `types.json`, snippet inventory, graph defaults. Each needs its own decision; none is a mapping row.

---

## 3. Blockers found in the first draft, and their resolution

| # | Blocker | Resolution in this plan |
|---|---|---|
| B1 | Vault-scoped Obsidian values written into global Basalt settings; per-vault dismissal cannot compensate | Phase A adds the vault tier; the import targets by declared scope (ADR-083 §2.1, §2.6) |
| B2 | `newLinkFormat` is **not** link style in Obsidian (`shortest`/`relative`/`absolute` path style); Basalt's `newLinkFormat` is `wikilink`/`markdown` | Field is not imported at all. Writing `"shortest"` into a `"wikilink" \| "markdown"` setting would feed an invalid value into link generation, i.e. malformed links written into notes |
| B3 | Link style in Obsidian is `useMarkdownLinks` (bool); Basalt has the same two modes, so a mapping exists | Phase B imports it into the **vault** tier — it changes what gets written into notes, so it must not ride on a global value |
| B4 | `theme` values are `obsidian`/`moonstone`, not `light`/`dark` | Explicit decode table (Phase B), unknown → skip with reason |
| B5 | `defaultViewMode` values are `source`/`preview` in Obsidian, `live-preview`/`reading` in Basalt | Explicit decode (Phase B) |
| B6 | `newFileLocation: "folder"` has no target — `specified-folder` exists as an option but **no setting holds the folder path** (`settings-data.ts:152`, no consumer) | `root`/`current` only in Phase B; `folder` is skipped with a reason until a destination-path setting exists |
| B7 | Graph import would write `WorkspaceSnapshot.graph_states`, which the frontend owns via `save_workspace_snapshot` — two writers, last-writer-wins clobber | Deferred. If ever built: a merge command under the session lock, not a snapshot write from onboarding |
| B8 | No state contract, so a dismissed or already-imported vault re-prompts | §5 state machine, returned by the plan command |
| B9 | Nothing validated imported values against the target's declared type/option set | §6 hard invariant + validation table + parity test |

---

## 4. Value validation is a first-class requirement

Every importer returns `Target::Setting { key, value }`, and **every** entry
passes through one validator before it can enter a plan:

```
validate_target(key, value) -> Outcome
  - key must be in IMPORT_KEYS            otherwise Skip(UnknownKey)
  - value must match the target's declared set/type   otherwise Skip(InvalidValue)
```

The declared sets are duplicated from TS (`settings-data.ts` unions +
`specs/*.ts` options) into one Rust table. A settings-side vitest asserts the
Rust import targets route to the same tiers as the TypeScript settings scope;
a Rust test asserts every mapping row in this plan produces a valid value.
This is what makes B2 structurally impossible rather than
caught-by-review: an invalid enum never reaches a settings store.

---

## 5. State machine

One command answers state and plan together, so a cached boolean cannot go stale:

```rust
#[derive(Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum ObsidianImportStatus {
    Pending { plan: PlanReport },
    Applied  { applied_at: u64, keys: usize },
    Dismissed,
    NothingToImport,
}

// router arm: "plan_obsidian_import" -> commands::onboarding::plan_obsidian_import(state, force)
```

Check order (fixed): no vault / no `.obsidian/` → `NothingToImport`; record
`dismissed` → `Dismissed`; record `applied` → `Applied`; else build plan → `Pending`
(or `NothingToImport` when the plan is empty). `force = true` (palette) skips the
`Dismissed`/`Applied` arms.

Record in `WorkspaceDb` (per vault), key `onboarding.obsidianImport`:

| Field | Written by | Cleared by |
|---|---|---|
| `dismissed: bool` | `dismiss_obsidian_import` | nothing (permanent for that vault) |
| `applied_keys: Vec<String>`, `applied_at` | `apply_obsidian_import` | `revert_obsidian_import` (removes exactly those keys) |

Lifecycle: `Pending → Applied` or `Pending → Dismissed`; both terminal for the
automatic path. `Applied → Pending` only through `force` after revert or after
the user edits Obsidian settings.

Ordering: write the record **before** committing values, and treat a failed
value write as "record rolled back". A crash between the two leaves a record for
keys that were not written — revert then deletes nothing, which is harmless; the
opposite (keys written, no record) would re-prompt and could double-apply.

---

## 6. Commands

```
commands/onboarding.rs
  plan_obsidian_import(state, force)          -> ObsidianImportStatus
  apply_obsidian_import(state, app)           -> AppliedReport { applied, counts }
  revert_obsidian_import(state, app)          -> RevertReport { removed }
  dismiss_obsidian_import(state)              -> ()
```

- Apply: build plan → split by declared scope → insert into the app tier
  (`config.settings`) and the vault tier (`WorkspaceDb::vault_settings`) only where
  the effective value is untouched (**absent from both tiers == default**, because
  `initSettings` merges stored values over `DEFAULTS` and `set_setting` only
  inserts written keys) → one flush per tier touched, outside the lock (ADR-067
  discipline) → return `applied` so TS merges without restart.
- Revert: delete the recorded keys from the tier that received them → one flush
  per tier → clear record. Deleting restores the default exactly.
- No `.obsidian/` write, no note I/O ⇒ ADR-063 choke-point does not apply.

---

## 7. Files

```
crates/basalt-onboarding/
├── Cargo.toml                 # serde, serde_json, thiserror
└── src/
    ├── lib.rs                 # pub mod + pub use
    ├── files.rs               # OBSIDIAN_FILES, 1 MiB cap
    ├── types.rs               # ObsidianFiles, Plan, PlanEntry, Outcome, Target
    ├── validate.rs            # per-key declared values (§4)
    ├── plan.rs                # plan_import(files, is_default, scope_of) -> Plan
    └── sources/
        ├── appearance.rs      # theme decode, accent, size, fonts
        ├── app.rs             # view mode, editor flags, tabSize
        ├── attachments.rs     # attachmentFolderPath decode
        ├── daily_notes.rs     # folder, format, template
        ├── templates.rs       # folder
        └── core_plugins.rs    # native leaf visibility

crates/basalt-napi/src/core/vault_settings.rs    # Phase A: overlay read/write, atomic save
crates/basalt-napi/src/commands/onboarding.rs   # read seam + 4 commands + *_impl
apps/desktop/src/renderer/features/onboarding/
├── components/ObsidianImportToast.tsx
├── hooks/useObsidianImport.ts
└── lib/{commands.ts, summary.ts, types.ts}
```

Read seam: canonical vault root + `.obsidian/<name>`, each checked with
`ensure_inside_vault` from `commands/common.rs`. **Not** `resolve_vault_path`
(it does a `.md` fallback and is for user note paths).

Trigger (TS): stage `ready` **and** (`BootResult.indexing == false` **or**
`vault://indexing-complete` for the current generation) → invoke once. Generation
bump → drop pending plan, re-invoke for the new vault.

---

## 8. Test matrix

| Layer | Test |
|---|---|
| crate unit | each Phase B mapping row, both decode branches, unknown value → `Skip`, malformed JSON, 1 MiB cap, missing file |
| crate unit | `validate_target` rejects every value outside its declared set (property-style: enumerate the union, assert the complement is rejected) |
| crate unit | regression lock: Obsidian's `newLinkFormat` never produces a target; attachment decode table matches ADR-083 §2.7 |
| parity (vitest) | Rust `IMPORT_KEYS` + declared sets == `settings-data.ts` keys/unions; every imported key's declared scope matches `SettingItemSpec.scope` |
| settings tier (Phase A) | `DEFAULTS ⊕ app ⊕ vault` merge order; write routing by scope; overlay survives restart and is cleared on root switch; pre-paint theme reads the last vault's overlay; `save_workspace_snapshot` never touches the overlay |
| command integration | `tempfile` vault with `.obsidian/`: default-only writes, one flush per tier, revert restores defaults per tier, record survives reopen, `.obsidian/` bytes unchanged, symlinked `.obsidian/` refused |
| state | `Dismissed` and `Applied` produce no toast; `force` bypasses both; crash order leaves no double-apply |

---

## 9. Work order

1. **Phase A — settings tier** (`scope` on `SettingItemSpec`, `vault_settings.rs`, merge, pre-paint read, settings UI badge) with its tests. Nothing about the import starts until this is green.
2. **Parity groundwork:** export `IMPORT_KEYS`, declared-value table, and scope table (Rust) with the vitest comparing them to `settings-data.ts`.
3. **Crate:** `types` → `validate` → `files` → the six sources → `plan` + unit tests.
4. **Commands:** read seam, 4 commands, `*_impl` tests, `generate_handler!` entries, `Cargo.toml` member.
5. **TS:** `useObsidianImport` gate, toast, palette commands, `shared/` settings merge.
6. **Acceptance:** open an Obsidian vault with a non-default attachment folder, link style, daily format, template folder, and accent → one toast → Apply → values visible in the settings UI marked vault-scoped → paste an attachment into the expected folder → open a second vault and confirm none of it leaked → revert restores defaults in that vault only → `.obsidian/` and note bytes unchanged.

Item 1 and 2 before 3 are deliberate: scope and vocabulary are what failed last
time, so both are built and tested first.

---

## 10. Non-goals

No graph writes into `WorkspaceSnapshot`, no hotkey import, no bookmarks import,
no theme CSS or snippets, no plugin `data.json` (kanban/dataview/excalidraw/
calendar), no `types.json`, no watcher on `.obsidian/`, no preview-before-apply
wizard, nothing added to the boot path beyond the pre-paint overlay read, and no
change to `save_workspace_snapshot` (recorded follow-up: partial-patch writes).

---

[^schema]: Obsidian values (`obsidian`/`moonstone`, `source`/`preview`,
    `useMarkdownLinks`) are from its config schema as understood, not verified
    against an in-repo fixture. Each is a decode row with an `unknown → Skip`
    arm, so a wrong assumption degrades to "not imported", never to an invalid
    value.
