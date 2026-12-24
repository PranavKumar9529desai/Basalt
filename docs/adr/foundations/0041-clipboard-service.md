# Clipboard service

> **Amended by [ADR-0149](0149-imperative-host-vault-runtime-app-api.md):**
> clipboard and file drag/drop are `BasaltHost` services with cleanup on vault
> switch/quit; no module-global clipboard/drag state or production window paste
> global. VS Code layering and MIME dispatch stand.

- Status: accepted

Adopt the VS Code three-layer clipboard model (§Decision 2/3): Layer 1 `ClipboardService` (OS access) in `shared/clipboardService.ts`; Layer 2 MIME-dispatched paste pipelines in `packages/editor/src/input` and `features/canvas`; Layer 3 feature copy/paste handlers in vault, canvas and editor commands. One shared service is imported by vault, editor, canvas and shell — never duplicated per feature. Product bar: Obsidian clipboard parity (image paste → embed, canvas node copy/paste across sheets, file-tree cut/copy with in-memory-only semantics).

**Reads are Electron-main** (§Decision 2/3): the main process calls `clipboard.read()` and exposes `text/plain`, `text/html` and the raw OS formats in one payload through the platform bridge — on Linux, Chromium writes the copied page's source URL as `chromium/x-source-url` (raw UTF-8), the provenance signal paste-ingest reads. `text/uri-list` is one more format in that same host payload, not a renderer-only probe. The Rust `arboard` reader and the `navigator.clipboard.read*` fallback are rejected: Chromium gates async clipboard reads behind `clipboard-read` and renders its permission bubble inside the app window. Writes still go through the OS clipboard so user-facing copies survive restart.

**Paste dispatch:** editor uses CM6 `domEventHandlers({ paste })`; canvas uses `@xyflow/react`. `image/*` → `save_attachment` + `![[relPath]]` (or image node); `text/html` → Markdown conversion; `text/uri-list` → file path → save+embed, or URL → link; `text/plain` → insert as-is. One paste is **one undo step** (plain text first, async upgrade). `save_attachment` supports `flat`/`by_note`/`by_type`/`by_date`/`vault_root`/`same_folder`/`subfolder` organization; `defaultPasteMode` (smart/keep/plain) and `pastedUrlMode` (always/smart/never) drive the pipeline; smart paste turns a URL pasted over a selection into `[text](url)`.

**Feature-owned copy state** (file-tree cut/copy, canvas node snapshot) stays in feature in-memory state, not in the shared service — it matches Obsidian's in-memory-only file-tree copy. Canvas copy/paste is JSON-snapshot based and frame-correct across sheets; OS-channel paste round-trips image/file/URL into nodes with notes. Existing image-paste behavior is generalized: `editor:paste` handles images, files, HTML, URLs and plain text.
