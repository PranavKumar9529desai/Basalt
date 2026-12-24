# ADR-0125: Unified Card Preview Surface and Thumbnail Isolation

> **Amended by [ADR-0149](../foundations/0149-imperative-host-vault-runtime-app-api.md), [ADR-0151](0151-vanilla-ui-signals-basalt-view.md), and [ADR-0152](../cache-storage/0152-workspacedb-persistence-authority.md):**
> `ViewServices.showNotice` is replaced by the host notice service; preview
> caches and boot prefetch are removed per ADR-0151/0152. Unified card surface
> and thumbnail isolation stand.

**Decision (TL;DR):** Markdown note cards render inside one unified `--sat-surface-2` card surface with background-transparent `.cm-editor` thumbnails (`readingExtensions({ thumbnail: true })`), static extension-based previews for non-Markdown binaries, and `ViewServices.showNotice` toasts for save confirmations.

**Date:** 2026-12-04
**Status:** Accepted

## Context

Card thumbnails in `CardsBody` and `FolderCard` mount live CodeMirror reading views alongside registered rich previews (`drawing`, `kanban`, `canvas`, `calendar`) and non-Markdown assets (`.pdf`, `.base`, images). Left unconstrained:

- Default `.cm-editor` styling (`background-color: var(--sat-editor-background, var(--sat-surface-1))`) and `bg-[var(--sat-surface-1)]` preview wrappers paint over the card's `--sat-surface-2` (or `FolderCard` paper `--sat-surface-3`), visually splitting the note title from its body into two distinct components.
- Live Markdown widgets (`dql`, `tasks`, `mermaid`) mounted inside every visible card would trigger background queries during grid scroll.
- Calling `open_note` on binary assets (`.pdf`, `.png`) or showing export confirmations (`Saved <folder>.base`) as inline toolbar banners pollutes both I/O and view chrome.

## Decision

1. **Single card surface + transparent preview hosts.** `NoteCard` owns `bg-[var(--sat-surface-2)]` exclusively at the card root; its `data-card-surface` button (`sat-ghost`), inline title wrapper, custom preview containers, and `[data-note-preview] .cm-editor` (`&.cm-editor` in `markdownThumbnail.ts` and `[data-note-preview] .cm-editor` in `editor.css`) remain strictly `background-color: transparent`. `FolderCard` mini-sheets follow the same contract over `--sat-surface-3`.
2. **Stubbed thumbnails & static asset classification.** `markdownThumbnail` mounts `readingExtensions({ thumbnail: true })` (stubbing async DQL, Tasks, and Mermaid blocks), truncates leading content past frontmatter, and shares LRU caches across cards; `assetPreviewForPath` classifies images and unregistered non-Markdown assets statically (`resolveAsset` / extension badges) without invoking `open_note`.
3. **Workbench toast notices via `ViewServices.showNotice`.** Non-blocking confirmations such as `Save as .base` dispatch through `ViewServices.showNotice` (top-right auto-dismissing toast) rather than inline status banners inside `BasesView`.

## Consequences

- `NoteCard` titles, previews, empty placeholders, and hover metadata scrims read as one continuous surface across light and dark themes (including custom Obsidian themes).
- Card rendering in `CardsBody` fires zero DQL/Task/Mermaid queries and zero `open_note` IPC calls for images, PDFs, or `.base` files.
- Feature views emit transient feedback through the workbench service seam (`ViewServices.showNotice`) without importing app-shell toast containers directly.
