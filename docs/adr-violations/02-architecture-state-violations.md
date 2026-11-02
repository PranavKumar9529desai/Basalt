# Architecture & State ADR Violations

> Audited 2026-10-23 · **re-verified against CONVENTIONS.md, ADR-004 and the oxlint rules 2026-10-25**.

## 0. The rule this report was based on does not exist

The audit asserted a rule — *"max 2 store files per feature, `core.ts` +
`persistence.ts`, no `store.ts`"* — and flagged 10 features for naming. **The
conventions say the opposite.** Verbatim:

`CONVENTIONS.md` §1.5 (canonical feature layout):

```
├── store/            ← Zustand store slice(s) (or store.ts if single file)
```

`CONVENTIONS.md` §2.4 — the "2" is a **slice** budget, not a filename:

> | Store slices per feature | 2 | Core + persistence. Not 5 files |

`CONVENTIONS.md` §3.2 — the actual invariant:

> - One store per feature. Not one store per slice.

ADR-004 agrees explicitly: *"Each feature's store lives in
`apps/desktop/src/renderer/features/<name>/store/` or `store.ts`."*

So `store.ts` is **allowed**, and the two-file budget governs *roles* (core vs
persistence), not names. The oxlint architecture plugin does not enforce store
filenames or counts either — its only `store/` rule prevents cross-feature
internal imports.

## 1. Re-verdicts

The real invariant is **one Zustand store per feature**. Re-checked against that:

| # | Feature | Current layout | Verdict |
|---|---|---|---|
| 1 | `assets` | `store.ts` | **FALSE** — `store.ts` is allowed |
| 2 | `bookmarks` | `store.ts` + `lib/persistence.ts` | **FALSE** — persistence in `lib/` satisfies the role split |
| 3 | `export` | `store.ts` | **FALSE** |
| 4 | `plugins` | `store.ts` | **FALSE** |
| 5 | `settings` | `store.ts` | **FALSE** |
| 6 | `kanban` | `store.ts` | **FALSE** |
| 7 | `search` | `store.ts` | **FALSE** |
| 8 | `tasks` | `store.ts` | **FALSE** |
| 9 | `templates` | `store.ts` | **FALSE** |
| 10 | `vault` | `store.ts` | **FALSE** |
| 11 | `tabs` | `store/` dir | **TRUE**, but not for the stated reason — the directory is fine; `store/recents.ts:48` creates a **second** store (`useRecentsStore`) alongside `useTabsStore` (`store/index.ts:22`) |
| 12 | `editor` | `store/activeNote.ts`, `store/index.ts` | **TRUE**, not for the stated reason — `store/activeNote.ts` creates **three** stores: `useActiveNoteStore:26`, `useTableCursorStore:57`, `useRenameSignalStore:76` |

## Totals

**2 TRUE · 10 FALSE.**

Both true findings violate *one store per feature*, and both are deliberate-looking
splits by concern. The action is not a rename — it is either a documented
exception in §3.2 ("a feature may own a second, non-overlapping store when the
lifetime differs") or merging the extra stores into the feature's core store.

`apps/desktop/src/renderer/features/onboarding/store.ts` is a new instance the audit missed,
and it is **not** a violation.
