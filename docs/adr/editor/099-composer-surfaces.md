# ADR-099: Composer Surfaces — Completion for Text, Overlay for Structure, One Write Function

**Decision (TL;DR):** A multi-step interaction is two surfaces, not one. Step 0 (typing a query) stays inside `@codemirror/autocomplete` behind exactly one `override` that dispatches to a priority-ordered provider list. Everything after a pick is a body-level overlay reached through a callback+resolver pair. Both write through one `applyWrite` that verifies the text it is about to replace.

## Status

Accepted (2026-11-11). New. Extends ADR-085 (window-scoped presentation), ADR-089 (keybinding scopes), ADR-050 (a leaf iframe is not a model for this).

**Implementation scope (accurate as of acceptance):** §1 step 0 and §4 are implemented — the provider registry behind one `override`, priority + fallthrough, provider rejection isolation, and `applyWrite`. **§1 steps ≥ 1, §2 (session field, anchor measurement, callback/resolver handoff), §3 (eager/staged policy) and §5 (single-slot arbitration) are designed and not yet built.** Nothing in the shipped code should be read as claiming them; the provider registry is the seam they will attach to.

## Context

The requested interaction — type a task trigger, pick "due date", pick a date, pick a priority — reads as one nested component. It is not, in either shipping product or in ours:

- **Obsidian's Tasks plugin** (`src/Suggestor/EditorSuggestorPopup.ts`, `Suggestor.ts:44-120`) derives its whole cascade from a **stateless pure function** `(line, cursorPos) → SuggestInfo[]`, re-run on every trigger. The suggest range is the entire line, `renderSuggestion` writes one line of plain text, and a pick is `replaceRange` + `setCursor`. The "nesting" is that after `📅` is inserted the line has a due symbol but no date, so the next derivation offers dates.
- **Its genuinely nested UI** (calendar, priority, recurrence) is `EditTask.svelte` + `DateEditor.svelte` mounted on `Modal.contentEl` — outside CodeMirror entirely.
- **The single-source design is a known landmine.** Obsidian's `EditorSuggest` is one dispatcher per plugin, so the Tasks auto-suggest occupies the task line and blocks other plugins' suggesters on it (`obsidian-tasks` issue #2780); the documented workaround is asking users to tune plugin load order. Ours has the same shape today: one `override` function that hand-handles `[[`, `[[Note#…]]` and `#`, with no room for a second provider.

Two constraints force the split. `CompletionResult.from` is a document offset and the list is a `<ul>` of one-line rows — a calendar or a priority grid cannot be expressed without fighting `maxRenderedOptions`, `selectOnOpen` and `interactionDelay`. Conversely, reimplementing completion (filtering, keyboard nav, match highlighting) outside CM is a large regression for zero gain.

Write-back is also duplicated today: `applyLinkTarget`, the inline wikilink apply, and the tag apply `\`${res} \`` — the last of which appends a space unconditionally and produces a double space when one already follows.

## Decision

### 1. Two surfaces, one seam

| | Step 0 | Steps ≥ 1 |
|---|---|---|
| Owner | `@codemirror/autocomplete`, exactly **one** `override` | body-level overlay, mounted once from `Overlays.tsx` |
| Because | the query *is* document text | the query is *not* text (calendar, grid) |
| Keys | CM `completionKeymap` (+ Tab to accept) | `useKeybindingScope({...}, {isolate: true})` |
| Accessibility | CM already sets `aria-activedescendant`, `aria-autocomplete` | `role="dialog"` + `role="listbox"`, non-modal, no focus trap |

The `override` dispatches to a **registered provider list with explicit priority and fallthrough**: a provider returning `null` passes to the next. This is the structural answer to #2780 — no provider can silently occupy a position it does not own.

The overlay handoff mirrors the existing paste chooser contract (`input/paste-extension.ts:60-66`): `onComposerStep(session, resolve)` / `onComposerClose(sessionId, reason)` with `resolve(input | null)`. `packages/editor` never imports React; the app shell owns pixels.

### 2. Anchor to a document position, measure on read

The session stores `{from, to, assoc}` — never a screen point — and the overlay re-measures with `coordsAtPos` on scroll, resize, `geometryChanged` and `docChanged`, published through a `ViewPlugin`'s `requestMeasure`. A store screen coordinate would be stale after the first rebuild.

### 3. Commit policy belongs to the flow

- **Eager** (task metadata): every pick writes immediately. `N` picks = `N` undo steps; Escape leaves earlier picks in place; the file is valid Markdown at every instant.
- **Staged** (insert flows): picks accumulate in the session and commit once. One undo step; Escape rolls back; the intermediate state never enters the file.

`policy` is a property of the flow, not a global setting, because the two are good at different things: annotating an existing line is eager, generating content is staged. Staged flows are also the only shape an untrusted plugin can express, since a session must be serializable data.

### 4. One write function

`applyWrite(view, {changes, selection, postfix?, userEvent?})`:

- each change may carry `expect`; it is verified against the current document **in the same synchronous task as the dispatch** — mismatch writes nothing and returns `false`. JS cannot interleave an external edit between the check and the dispatch, so this needs no lock.
- `postfix` resolves against current text: `close-brackets` does not add `]]` when `]]` follows; `space` does not add a space before whitespace, `,`, `.`, `)` or `;`.
- one `dispatch` per call ⇒ one undo step. `addToHistory.of(false)` is forbidden: if a user can stop mid-flow, the document must undo to exactly where they stopped.

All existing write paths route through it.

### 5. One composer at a time, and it is short-lived

A single slot app-wide. A new open replaces an eager or empty session and is **rejected** when a staged draft is non-empty (silently discarding typed data is the only unrecoverable failure). `isolate: true` scopes swallow unbound keys, including `Mod+Z`, which is acceptable only because a composer is a milliseconds-long interaction.

### 6. A composer never opens inside a rendered query block

A task row inside a ```tasks fence belongs to another file (`(path, line)`, not a range in this document), and the widget collapses to source when the caret enters its span. That path routes to the existing task modal.

## Consequences

- `createSuggestionsPlugin(onFetchLinks?, onFetchTags?, onFetchNoteOutline?)` and `SUGGESTIONS_THEME` keep their signatures; provider registration is additive, so no call site churns.
- The tag double-space bug disappears with the duplicated apply functions.
- The overlay is additive to the provider registry: the flat cascade (Obsidian parity) ships without it, and a grid surface is added behind the same seam when a flow needs one.
- Untestable in jsdom: anchor placement. jsdom has no layout, so anchor correctness is verified in the app, not by unit test.
