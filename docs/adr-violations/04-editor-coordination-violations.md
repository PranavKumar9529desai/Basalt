# Editor & Document Coordination ADR Violations

> Audited 2026-10-23 · **re-verified against ADR-073, ADR-066 and the editor registry 2026-10-25**.

## 0. ADR-073 contradicts itself, and the code follows the half the audit ignored

The audit read only ADR-073's **Decision** ("mutations targeting an open document
MUST be routed through the live CM6 transaction pipeline"). The same ADR's
**Implementation Notes** prescribe the opposite shape:

```
flushPathIfDirty(path) → Rust disk command → editorControllerRegistry.reloadPath(path)
```

That is exactly what the task-widget path does
(`apps/desktop/src/renderer/shared/useViewServices.ts:116-135`), and `reloadPath` fans out to
every controller holding the path (`features/editor/lib/registry.ts:49-53`),
re-reading disk and dispatching a whole-document replacement
(`lib/controller/controller.ts:820-840`).

So for task toggles the behaviour is **documented, not accidental** — but it is a
reload, not the live transaction the Decision section promises. The two sections
need reconciling; whoever wrote the audit picked a side.

Also: there is no `ActiveDocumentCoordinator` symbol in the tree. The thing the
ADR describes is implemented as `editorControllerRegistry`.

## 1. Re-verdicts

| # | Finding | Verdict |
|---|---|---|
| 1 | `rowActions.ts` invokes `toggle_task` unconditionally | **DELIBERATE** — the widget seam flushes the dirty note first, then reloads; matches ADR-073's implementation notes |
| 2 | `tasks/mod.rs` writes to disk without an editor check | **DELIBERATE** — same path as (1); Rust has no open/dirty signal by design, dirty state lives in the frontend registry |
| 3 | `notes/tags.rs:126` tag rename/removal | **TRUE** — no flush, no reload of affected open panes; a dirty note with a tag edit on disk can be overwritten by the next save |
| 4 | `notes/rename.rs` / `rename_attachments.rs` link rewrites | **TRUE** — `rename.rs` registers self-write markers and the frontend rekeys the renamed path, but the *other* candidate notes whose links were rewritten are never resynchronized or flushed |

## Totals

**2 TRUE · 2 DELIBERATE.**

The two TRUE findings share one shape and one fix: after an out-of-band write to a
path, call the same `flushPathIfDirty` → write → `reloadPath` sequence the task
widget uses, for **every** note the command touched — not just the primary path.
Tag rename already knows its batch (`changed` in `tags.rs`); it just stops at the
Rust boundary.
