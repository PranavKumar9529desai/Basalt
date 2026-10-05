# Wayfinder Map: Omarchy-Inspired 3D Theme Picker

> Canonical planning artifact. Tickets live in `tickets/`.
> Frontier query: open tickets (`status: open`) with no unresolved `Blocked by` entries, in ticket order.
> Resolving: write the answer into the ticket's **Resolution** section, flip `status: closed`, append a gist line to **Decisions so far** below.

## Destination

Deliver an Omarchy-inspired 3D coverflow theme picker for Basalt, callable via the "Open theme picker" command and from Settings > Appearance. Features a buttery 60fps 3D perspective carousel with keyboard navigation (arrows + type-to-jump), token-scoped live miniature workspace preview cards, and real-time live morphing of the background app with commit-on-Enter and revert-on-Escape.

Reaching the end of this map:

1. Command `"theme:open-picker"` opens the full-screen 3D coverflow overlay.
2. Each carousel card shows a crisp, token-accurate miniature Basalt window (file tree, tab bar, editor with syntax highlighting, ribbon, status bar).
3. Stepping through themes dynamically morphs the background vault in real time.
4. Pressing `Enter` commits the theme to settings and storage; pressing `Escape` cleanly restores the previous theme.
5. All overlay code is lazy-loaded (zero impact on boot time per ADR-020).

## Notes

- Domain: UI / Theme system / 3D CSS transforms for Basalt (Tauri + React + Tailwind + `@workspace/theme`).
- Solo developer mode: local markdown files; no GitHub issues / PRs needed.
- Skills to consult: `codebase-design`, `prototype`, `domain-modeling`.
- Standing decisions (settled with user):
  - **Option A chosen**: Live miniature app canvas (token-scoped micro-UI using real `--sat-*` tokens and `data-theme`), not static images or bentos.
  - **Live morphing enabled**: Dynamic real-time preview of the actual background app as you navigate cards, with clean rollback on cancel.
  - **Input model**: Arrow keys (`←` / `→`, `h` / `l`), type first character to jump, Enter to confirm, Escape to cancel.
  - **Theme roster**: Build the engine against existing themes first (`dark`, `light`, `catppuccin-mocha`, `catppuccin-latte`, `dracula`, `solarized-dark`, `solarized-light`), new themes are easily added to `packages/theme` later.

## Decisions so far

- (2026-09-25, session start) Settled interaction model: Option A (token-scoped miniature workspace preview card), live-morphing background, arrow + first-character jump navigation, "Open theme picker" command.
- (2026-09-25) T3: Implemented `useLiveThemePreviewStore` (Zustand) + hooks for live theme morphing with commit/revert/cleanup; comprehensive Vitest coverage.
- (2026-09-25) T1: Implemented `ThemePreviewCard` micro-workspace presentational component in `packages/ui` with scoped tokens, mock note, tabs, explorer, and 4-color palette swatches.
- (2026-09-25) T2: Implemented `ThemeCarousel` 3D perspective coverflow stage in `packages/ui` with cubic-bezier spring easing, depth blur, and spotlight typography.
- (2026-09-25) T4: Implemented `useThemePickerNavigation` input engine in `packages/ui` supporting wrapping arrow navigation, Vim keys, and first-letter cycling.
- (2026-09-25) T5: Integrated `ThemePickerModal` via lazy `Overlays.tsx`, registered `theme:open-picker` command in palette, wired live morphing and rollback.

## Tickets

| Ticket                                                                                              | Type      | Blocked by                                                                                                                            | Status     |
| --------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| [T1 — Live Miniature Workspace Preview Card](tickets/T1-preview-card-micro-canvas.md)               | prototype | —                                                                                                                                     | **closed** |
| [T2 — Coverflow 3D Perspective Stage](tickets/T2-coverflow-3d-stage.md)                             | prototype | [T1](tickets/T1-preview-card-micro-canvas.md)                                                                                         | **closed** |
| [T3 — Live-Morphing Controller & Revert Machine](tickets/T3-live-morphing-controller.md)            | task      | —                                                                                                                                     | **closed** |
| [T4 — Navigation & Input Engine (Arrows + Type-to-Jump)](tickets/T4-navigation-and-input-engine.md) | task      | [T2](tickets/T2-coverflow-3d-stage.md)                                                                                                | **closed** |
| [T5 — Command, Modal Shell & Integration](tickets/T5-modal-shell-and-command-integration.md)        | task      | [T2](tickets/T2-coverflow-3d-stage.md), [T3](tickets/T3-live-morphing-controller.md), [T4](tickets/T4-navigation-and-input-engine.md) | **closed** |

## Not yet specified (Fog of war)

- Expanding theme catalog with Omarchy-authentic palettes (Solitude, Tokyo Night, Nord, Gruvbox, etc.) after the picker engine lands.
- Smooth CSS color transition timing during live morphing (tuning duration vs performance on low-end GPUs).
- Trackpad gesture velocity / swipe physics for the 3D carousel.

## Out of scope

- Custom theme editor / user-authored CSS in this initial phase (use existing theme token pipeline).
- Webview multi-window previews.
