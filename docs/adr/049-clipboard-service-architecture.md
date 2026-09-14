# ADR-049: Clipboard Service Architecture — VS Code Model

**Decision (TL;DR):** Clipboard service: VS Code model, typed session clipboard, rich paste

**Status:** Accepted; Phases 1–6 implemented (2026-09-12)  
**Date:** 2026-09-12  
**Supersedes:** `docs/clipboard-plan.md`, `docs/clipboard-research.md` (removed — distilled here)

---

## Context

Clipboard behavior was scattered and thin. Each surface hand-rolled its own
clipboard access with no shared abstraction:

| Surface                | Before                                                                                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Editor image paste** | `pasteImageExtension` handled images only; `editor:paste` command used `navigator.clipboard.readText()` — no file/HTML/URL support, not atomic |
| **Canvas paste**       | `// TODO: paste from clipboard` stub                                                                                                           |
| **File tree cut/copy** | `useVaultClipboard` React state — died on restart, no copy-as                                                                                  |
| **Settings**           | Missing paste mode, URL-paste, `same-folder`/`subfolder` attachment modes                                                                      |

Product bar is Obsidian clipboard parity (image paste → embed, canvas node
copy/paste across sheets, file-tree cut/copy with in-memory-only semantics).
Research established VS Code's `IClipboardService` as the model: a
platform-level clipboard abstraction consumed by all features, instead of each
feature reaching directly at the OS clipboard.

---

## Decision

Adopt the **VS Code three-layer clipboard model**:

```
Layer 1: ClipboardService (OS + in-memory typed)   shared/clipboardService.ts
Layer 2: Paste pipeline (MIME-type dispatch)       packages/editor/input, features/canvas
Layer 3: Feature copy/paste handlers               features/vault, features/canvas, editor commands
```

1. **Single `ClipboardService`** in `shared/` (cross-feature infrastructure,
   imported by vault, editor, canvas, shell — never duplicated per feature):
   - _System clipboard_ (`readText`/`writeText`, `readImage`/`writeImage`) via
     `@tauri-apps/plugin-clipboard-manager` — persists across restarts.
   - _Typed session clipboard_ (`writeTyped`/`readTyped`/`clearTyped`/
     `clearAllTyped`) — in-memory, **session-only**, cleared on boot
     (`Boot.tsx` calls `clearAllTyped()` so stale cut/canvas state never
     survives a restart).
   - **Hash invalidation**: on every `writeText`, store a hash of the OS text;
     on `readTyped`, re-read and compare — if the OS clipboard changed
     externally the typed state is stale → `clearAllTyped()`. Mirrors VS Code's
     `BrowserClipboardService.computeResourcesStateHash()`.
2. **Typed keys** (registered constants `CLIPBOARD_KEYS`): `vault:files`
   (cut/copy paths), `canvas:nodes` (node/edge JSON snapshot + offset so a copy
   duplicates into any canvas and repeats cascade), `editor:selection`.
3. **Paste pipelines dispatch on MIME type** (editor = CM6
   `domEventHandlers({ paste })`; canvas = `@xyflow/react`):
   `image/*` → `save_attachment` + insert `![[relPath]]` (or image node);
   `text/html` → convert to Markdown; `text/uri-list` → file path → save+embed,
   or URL → link; `text/plain` → insert as-is. All editor operations land as a
   **single undo step**.
4. **File-tree clipboard** replaces `useVaultClipboard` React state: cut/copy
   stored in the typed session clipboard, with a **copy-as** submenu (relative
   path / wikilink / markdown).

---

## Consequences

- Existing image-paste behavior is preserved but generalized — `editor:paste`
  now handles images, files, HTML, URLs, and plain text.
- Canvas copy/paste is JSON-snapshot based and frame-correct across sheets;
  OS-channel paste (image/file/URL → nodes) round-trips with notes.
- Session-only typed state is a deliberate discard-on-restart choice (matches
  Obsidian file-tree copy, which is also in-memory only). User-facing text
  copies always go through the OS clipboard.
- Phases 5–6 are **complete**: `defaultPasteMode` (smart/keep/plain) and
  `pastedUrlMode` (always/smart/never) Files & Links settings drive the
  unified paste pipeline; `save_attachment` supports `flat`/`by_note`/
  `by_type`/`by_date`/`vault_root`/`same_folder`/`subfolder` organization;
  smart paste turns a URL pasted over a selection into `[text](url)`.
