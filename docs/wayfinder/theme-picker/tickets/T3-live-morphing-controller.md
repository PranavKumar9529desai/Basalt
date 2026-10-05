# T3: Live-Morphing Controller & Revert Machine

- **Type**: task
- **Status**: closed
- **Blocked by**: —

## Question

How does the theme picker orchestrate live background morphing on `<html>` without dirtying persisted user settings until confirmed, and cleanly reverting on cancel/unmount?

## Context & Details

The user specified: "Live morphing I have more plan for this (it will be one of the awesome features of Basalt)".
When the user arrows through the carousel, we want the entire Basalt application behind the semi-transparent dimmed overlay to dynamically update to match the highlighted theme in real time!

Requirements:

1. **Transient Application**:
   - As `activeIndex` changes, temporarily update `document.documentElement.setAttribute("data-theme", candidateThemeId)` and `document.documentElement.dataset.themeMode = themeMode(candidateThemeId)`.
   - Do NOT persist to `localStorage` or `config.json` while merely browsing.
2. **Commit Flow (Enter / Click on Active Card)**:
   - Call `setSetting("theme", confirmedThemeId)`.
   - Updates Zustand store, `localStorage`, and Rust backend persistence.
   - Close picker.
3. **Revert Flow (Escape / Click Backdrop / Cancel)**:
   - Immediately restore the original theme that was active when the picker was opened.
   - Restore `document.documentElement.setAttribute("data-theme", initialThemeId)`.
   - Close picker.
4. **Safety & Cleanup**:
   - In a `useEffect` cleanup handler, if the modal unmounts unexpectedly, restore the original theme unless explicitly committed.
   - Smooth CSS transitions on background properties (optional subtle `--sat-*` color transition) for silky morphing.

## Deliverable

A hook or controller `useLiveThemePreview({ initialThemeId, onCommit, onRevert })` managing the DOM attribute sync and state rollback.

## Resolution

Implemented `useLiveThemePreviewStore` (Zustand) and associated hooks in `apps/tauri/src/features/settings/lib/useLiveThemePreview.ts`:

- **Store**: `useLiveThemePreviewStore` with `isOpen`, `initialThemeId`, `candidateThemeId`, `open()`, `close()`, `setCandidate()`, `commit()`, `revert()`.
- **Live DOM morphing**: `setCandidate()` calls `applyThemeToDOM()` immediately (synchronous, no React render cycle) — updates `data-theme` and `data-theme-mode` on `<html>` for zero-flash morphing.
- **Transient safety**: Browsing candidates never calls `setSetting()` — no localStorage or Rust backend writes.
- **Commit**: `commit()` calls `setSetting("theme", candidateThemeId)` to persist, then closes.
- **Revert**: `revert()` (or Escape/backdrop) calls `applyThemeToDOM(initialThemeId)` and closes without persisting.
- **Cleanup**: `useThemePickerController().registerCleanup()` returns a cleanup fn that reverts on unmount if still open.
- **Tests**: Comprehensive Vitest suite in `useLiveThemePreview.test.tsx` covering all requirements:
  - Browsing changes DOM without `setSetting` calls
  - `commit()` calls `setSetting` with chosen theme
  - `revert()` restores initial theme
  - Unmount while open safely reverts
