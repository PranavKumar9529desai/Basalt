# Plan — Obsidian Configuration Import (v1)

Status: draft for review. Supersedes the scope in ADR-083 until the ADR is re-cut.
Target: `feat/obsidian-onboarding`.

This plan exists because the first draft had a scope error, not a detail error: it
imported **vault-scoped** Obsidian settings into **app-scoped** Basalt settings,
and it did not validate imported values against Basalt's own option vocabularies.
Every issue below is a consequence of that, and each one is resolved by scoping
before mapping.

---

## 1. The governing fact

Basalt stores **every** setting in one global map: `AppConfig.settings`
(`core/config.rs`), written by `set_setting` (`commands/settings.rs`) and read
pre-paint by `theme_from_disk()`. Tier 3 (`.basalt/`) currently holds **workspace
state only** — `WorkspaceSnapshot { tabs, pinned_commands, tree_expanded_folders,
graph_states, recent_templates, recent_files }` (`crates/basalt-types/src/workspace.rs`)
— and contains no settings field.

So today: appearance, editor, files/links, dailies, templates are all **global**,
even though `core/config.rs`'s header comment calls Tier 3 "workspace &
appearance". That comment is aspirational.

Obsidian is the opposite: **almost everything in `.obsidian/` is vault-scoped**,
including `appearance.json`. Only the vault registry and account-level state live
above the vault.

Implication, and the reason the first draft's §2.4 contradicted itself: an
imported `attachmentFolder` from vault A changes behaviour in vault B. No amount
of per-vault dismissal fixes a global value.

---

## 2. Scope split (the decision this plan makes)

Route by **scope**, not by fidelity.

### v1 — app-scoped keys only (ships now)

Keys that Basalt already treats as global preferences and that cannot change how
bytes are written into notes:

| Obsidian source | Value decode | Basalt key |
|---|---|---|
| `appearance.json` → `theme` | `"obsidian"` → `dark`, `"moonstone"` → `light`, `"system"`/unknown → skip[^schema] | `theme` (theme id, options from `themeOptions`) |
| `appearance.json` → `accentColor` | normalise to `#rrggbb`, reject anything else (spec is a `color` control; presets are 6-digit hex) | `accentColor` |
| `appearance.json` → `baseFontSize` | integer, clamp **12–24** (`specs/appearance.ts` slider min/max) | `fontSize` |
| `appearance.json` → `interfaceFontFamily` / `textFontFamily` / `monospaceFontFamily` | **first family only** (drop the CSS fallback stack; the control is a system-font picker), must appear in `get_system_fonts()`, else skip | `fontFamily` / `textFontFamily` / `monospaceFontFamily` |
| `app.json` → `defaultViewMode` | `"source"` → `live-preview`, `"preview"` → `reading`, else skip[^schema] | `defaultViewMode` (`live-preview`\|`reading`) |
| `app.json` → `readableLineLength`, `strictLineBreaks`, `foldHeading`, `autoPairBrackets`, `vimMode` | booleans, copied | same-named keys |
| `app.json` → `showLineNumber` | boolean | `showLineNumbers` |
| `app.json` → `useTab` + `tabSize` | `useTab: true` → `"tab"`; otherwise number → `"2"`/`"4"`; anything else → skip | `tabSize` (**string** union `"2"`\|`"4"`\|`"tab"`, not a number) |

v1 does **not** touch: link format, attachment folder/organization, new-file
location, daily/periodic notes, templates, graph, core-plugin visibility,
hotkeys, bookmarks, theme ports.

Three of these rows are not copies: `tabSize` changes **type** (Obsidian number →
Basalt string union), `theme` and `defaultViewMode` change **vocabulary**. A raw
copy of any of them writes a value the target does not accept — which is exactly
how the first draft would have broken link generation. §4 makes that impossible
structurally.

Why these are safe: they change rendering and defaults for new UI, never the
content of a note. Worst case is a cosmetic preference the user did not expect,
and revert is exact.

### v1.5 — requires a per-vault settings tier (blocked, own ADR)

Vault-scoped Obsidian settings cannot be imported honestly until Basalt has a
vault-scoped settings layer. That is a prerequisite, not a detail:

- **Prerequisite ADR:** settings tiering — a vault overlay merged over
  `AppConfig.settings` at init (`global ⊕ vault`), persisted in the Tier-3 store
  (`.basalt/settings.json` or a `settings` key in `workspace.redb`), write path in
  `set_setting` routing by tier, and settings UI showing which scope a value
  lives in.
- **Consequence to design for:** pre-paint theme (`theme_from_disk`) would have
  to read the *last vault's* overlay, not just `config.json`.
- **Then importable:** `attachmentFolderPath` (decode, §4), `newFileLocation`
  (only `root`/`current`; `folder` needs a destination-path setting that does not
  exist), `daily-notes.json`, `templates.json` folder, `core-plugins.json`
  visibility, `graph.json`.

### Deferred indefinitely

`hotkeys.json` (overrides live in `localStorage`, no Rust persistence path),
`newLinkFormat` (no target — §3), `cssTheme` (theme-port matching, Tier 2 in the
ADR), plugin `data.json` for kanban/dataview/excalidraw/calendar, `types.json`,
snippets. Each needs its own decision; none is a mapping row.

---

## 3. Blockers found in the first draft, and their resolution

| # | Blocker | Resolution in this plan |
|---|---|---|
| B1 | Vault-scoped Obsidian values written into global Basalt settings; per-vault dismissal cannot compensate | §2 scope split: v1 imports app-scoped keys only; the rest wait for the settings tier |
| B2 | `newLinkFormat` is **not** link style in Obsidian (`shortest`/`relative`/`absolute` path style); Basalt's `newLinkFormat` is `wikilink`/`markdown` | Field is not imported at all. Writing `"shortest"` into a `"wikilink" \| "markdown"` setting would feed an invalid value into link generation, i.e. malformed links written into notes |
| B3 | Link style in Obsidian is `useMarkdownLinks` (bool); Basalt has the same two modes, so a mapping exists | Deferred to v1.5 with the vault tier: it changes what gets written into notes, so it must not ride on a global setting |
| B4 | `theme` values are `obsidian`/`moonstone`, not `light`/`dark` | Explicit decode table (v1), unknown → skip with reason |
| B5 | `defaultViewMode` values are `source`/`preview` in Obsidian, `live-preview`/`reading` in Basalt | Explicit decode (v1) |
| B6 | `newFileLocation: "folder"` has no target — `specified-folder` exists as an option but **no setting holds the folder path** (`settings-data.ts:152`, no consumer) | Not imported; `root`/`current` only, and even those move to v1.5 |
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
`specs/*.ts` options) into one Rust table. A vitest asserts the Rust table equals
the TS unions; a Rust test asserts every mapping row in this plan produces a
valid value. This is what makes B2 structurally impossible rather than
caught-by-review: an invalid enum never reaches `config.settings`.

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

#[tauri::command] fn plan_obsidian_import(state, force: bool) -> AppResult<ObsidianImportStatus>;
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

Ordering: write the record **before** committing config, and treat a failed
config write as "record rolled back". A crash between the two leaves a record for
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

- Apply: build plan → under `config.write()` insert only keys absent from
  `config.settings` (**absent == default**, because `initSettings` merges the
  backend over TS `DEFAULTS` and `set_setting` only inserts written keys) → clone
  → `save_config` outside the lock (ADR-067 discipline) → return `applied` so TS
  merges without restart.
- Revert: delete the recorded keys → one `save_config` → clear record. Deleting
  restores the default exactly.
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
    ├── plan.rs                # plan_import(files, is_default) -> Plan
    └── sources/
        ├── appearance.rs      # theme decode, accent, size, fonts
        └── app.rs             # view mode decode, editor flags

apps/tauri/src-tauri/src/commands/onboarding.rs   # read seam + 4 commands + *_impl
apps/tauri/src/features/onboarding/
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
| crate unit | each mapping row of §2 v1, both decode branches, unknown value → `Skip`, malformed JSON, 1 MiB cap, missing file |
| crate unit | `validate_target` rejects every value outside its declared set (property-style: enumerate the union, assert the complement is rejected) |
| crate unit | **`newLinkFormat` / `newFileLocation` / attachments are absent from v1 output** — regression lock for B2/B6 |
| parity (vitest) | Rust `IMPORT_KEYS` == the v1 keys in `settings-data.ts`; Rust declared sets == TS unions |
| command integration | `tempfile` vault with `.obsidian/`: default-only writes, exactly one `save_config`, revert restores defaults, record survives reopen, `.obsidian/` bytes unchanged, symlinked `.obsidian/` refused |
| state | `Dismissed` and `Applied` produce no toast; `force` bypasses both; crash order leaves no double-apply |

---

## 9. Work order

1. **Parity groundwork:** export `IMPORT_KEYS` + declared-value table (Rust) and the vitest that compares it to `settings-data.ts`.
2. **Crate:** `types` → `validate` → `files` → `sources/appearance` → `sources/app` → `plan` + unit tests.
3. **Commands:** read seam, 4 commands, `*_impl` tests, `generate_handler!` entries, `Cargo.toml` member.
4. **TS:** `useObsidianImport` gate, toast, palette commands, `shared/` settings merge.
5. **Acceptance:** fresh Obsidian vault → one toast → Apply → theme/accent/font/view-mode/editor prefs match → no `.obsidian/` or note byte changed → dismiss survives restart → revert restores defaults.

Item 1 before 2 is deliberate: the vocabulary contract is the thing that failed
last time, so it is built first and tested first.

---

## 10. Non-goals (v1)

Bare minimum, stated so it cannot creep: no vault settings tier, no graph writes,
no link/attachment/folder semantics, no hotkeys, no bookmarks, no theme CSS, no
plugin enable-state, no watcher, no preview-before-apply wizard, nothing on the
boot path.

---

[^schema]: Obsidian values (`obsidian`/`moonstone`, `source`/`preview`,
    `useMarkdownLinks`) are from its config schema as understood, not verified
    against an in-repo fixture. Each is a decode row with an `unknown → Skip`
    arm, so a wrong assumption degrades to "not imported", never to an invalid
    value.
