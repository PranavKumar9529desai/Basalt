# 13 — Paste UX: provenance, warnings, chooser

**Type:** task
**Status:** resolved
**Blocked by:** 07, 09

## Question

What does the user see when a paste is recognized, degraded, or partially failed?

## Context

Extension of the existing Paste-As chooser (`features/editor/lib/pasteAsPicker.ts`,
`components/PasteAsPicker.tsx`): "Paste as Markdown (cleaned)", "Keep interactive",
"Paste as image", "Plain text", plus a provenance line ("Pasted from Claude").
Warnings are non-blocking and reversible. Settings: per-source toggles, media fetch
on/off, math normalization always on.

## Done when

- Chooser shows the detected source and the chosen lane, and every option is
  reachable by keyboard.
- A failed media fetch and an unsupported widget both surface one honest warning.
- Undo returns the note to exactly the pre-paste bytes (test).

## Repo constraints (verified)

- `features/editor/hooks/` already holds 4 hooks (`useEditor`, `useCommandPaletteSteps`,
  `useNoteIO`, `useLatestRef`) and the per-feature cap is 4. Paste UX state must ride
  the existing module store (`lib/pasteAsPicker.ts`) or `useNoteIO`, never a 5th hook.
- Settings keys are registered per feature (`features/settings/lib/specs/filesLinks.ts`)
  with defaults in vault settings — name the keys and defaults here rather than
  inventing a store.
- There is no global toast manager; the non-blocking warnings (failed media fetch,
  unsupported widget) attach to the Paste-As widget anchor so they are dismissible and
  never a second notification system.

## Answer

Provenance from an exact-host map (lookalikes → unknown), rendered as text only; lane
labels on the keep-formatting option; options omitted when they cannot apply; Escape
resolves null. Warnings collapse to one line per paste, attach to the picker anchor or
the caret, dismiss per paste, and are invalidated by a monotonic paste token.

Settings reach the editor through the sanctioned `PastePolicy` seam (extended in
`packages/views`) rather than a cross-feature import: `pasteMediaFetch` (off skips
materialization only) and `pasteShowProvenance`. Math normalization stays always-on.

Commit `9dc1b756`. That commit was created twice: the first object was truncated to
zero bytes by a filesystem-level write failure (along with the branch ref and two other
objects). The ref was restored to `2acc8ec9` and the commit re-created from the intact
worktree; the re-created sha is the one above.
