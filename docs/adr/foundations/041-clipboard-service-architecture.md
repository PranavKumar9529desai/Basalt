# ADR-041: Clipboard Service Architecture — VS Code Model

**Decision (TL;DR):** Clipboard service: VS Code model, OS clipboard + rich paste

**Status:** Accepted; Phases 1–6 implemented (2026-09-12); amended 2026-11-13
(clipboard reads are Electron-main)
**Date:** 2026-09-12
**Amended by:** [ADR-105](../editor/105-paste-ingest-and-normalization.md) — the
native-first read path is the Electron main process, not the Rust arboard plugin.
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
Layer 1: ClipboardService (OS)                       shared/clipboardService.ts
Layer 2: Paste pipeline (MIME-type dispatch)         packages/editor/src/input, features/canvas
Layer 3: Feature copy/paste handlers                 features/vault, features/canvas, editor commands
```

1. **Single `ClipboardService`** in `shared/` (cross-feature infrastructure,
   imported by vault, editor, canvas, shell — never duplicated per feature):
   OS clipboard access only — `readText`/`writeText`, `writeHtml`,
   `readImage`/`writeImage` — via the Electron clipboard bridge and
   the Electron renderer `navigator.clipboard`. Persists across restarts. Feature
   copy state (file-tree cut/copy, canvas node snapshot) stays in feature-owned
   in-memory state, not in the shared service.
   **Reads are native-first:** the Rust plugin (arboard) answers text and image
   reads; `navigator.clipboard.read*` is only a fallback for when the plugin
   module is absent, because Chromium gates async clipboard reads behind the
   `clipboard-read` permission and Chromium renders its "allow clipboard" bubble
   inside the app window — a website affordance in a native editor. The one
   exception is canvas `text/uri-list` (file-manager copies), which has no
   native equivalent and is probed only when the clipboard held neither text
   nor an image.
   _(Amended 2026-11-13: reads are Electron-main `clipboard.read()` plus raw OS
   formats; the arboard plugin and the `navigator.clipboard` read fallback are
   historical. See the Amendment.)_
2. **Paste pipelines dispatch on MIME type** (editor = CM6
   `domEventHandlers({ paste })`; canvas = `@xyflow/react`):
   `image/*` → `save_attachment` + insert `![[relPath]]` (or image node);
   `text/html` → convert to Markdown; `text/uri-list` → file path → save+embed,
   or URL → link; `text/plain` → insert as-is. All editor operations land as a
   **single undo step**.

---

## Consequences

- Existing image-paste behavior is preserved but generalized — `editor:paste`
  now handles images, files, HTML, URLs, and plain text.
- Canvas copy/paste is JSON-snapshot based and frame-correct across sheets;
  OS-channel paste (image/file/URL → nodes) round-trips with notes.
- Feature copy state is deliberately in-memory only (matches Obsidian file-tree
  copy, which is also in-memory only). User-facing text copies always go
  through the OS clipboard, so they survive restarts.
- Phases 5–6 are **complete**: `defaultPasteMode` (smart/keep/plain) and
  `pastedUrlMode` (always/smart/never) Files & Links settings drive the
  unified paste pipeline; `save_attachment` supports `flat`/`by_note`/
  `by_type`/`by_date`/`vault_root`/`same_folder`/`subfolder` organization;
  smart paste turns a URL pasted over a selection into `[text](url)`.

---

## Amendment — 2026-11-13

**Reads are Electron-main, not the Tauri-era plugin.** After the Electron port
([ADR-091](091-desktop-runtime-migration-electron-napi.md)) the read path is the
main process calling `clipboard.read()`, exposed to the renderer through the
platform bridge. Measured: it returns `text/plain`, `text/html`, and the raw OS
formats in one call — on Linux, Chromium writes the copied page's source URL as
`chromium/x-source-url` (raw UTF-8), which is the provenance signal
[ADR-105](../editor/105-paste-ingest-and-normalization.md) reads.

What this replaces, precisely:

- **The Rust plugin (arboard) as the text/image reader** is historical. There is
  no in-renderer plugin read path, and no module-absence fallback to
  `navigator.clipboard.read*`.
- **`navigator.clipboard.read*` as the fallback** is historical for the same
  reason it was never preferred: Chromium gates async reads behind
  `clipboard-read`, and its permission bubble renders inside the app window.
- **`text/uri-list`** is now one more format in the same host payload, not a
  renderer-only probe performed after text and image reads fail.

Unchanged: the three-layer model, the single `ClipboardService` as an
abstraction, feature-owned in-memory copy state, the MIME-dispatch paste
pipelines, and "one paste is one undo step" (restated by ADR-105 as plain text
first, async upgrade, one undo). Writes still go through the OS clipboard so
user-facing copies survive restart.
