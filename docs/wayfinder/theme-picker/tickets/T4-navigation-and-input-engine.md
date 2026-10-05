# T4: Navigation & Input Engine (Arrows + Type-to-Jump)

- **Type**: task
- **Status**: closed
- **Blocked by**: [T2: Coverflow 3D Perspective Stage](T2-coverflow-3d-stage.md)

## Question

How should keyboard navigation (arrow keys, wrapping/clamping, first-character key jumps) and mouse interaction be handled within the theme picker?

## Context & Details

User requirement: "simple arrow navigation and type first character to go that theme".

Requirements:

1. **Arrow Keys & Vim Navigation**:
   - `ArrowLeft` / `h`: Move to previous theme. Clamped or circularly wrapped (configurable).
   - `ArrowRight` / `l`: Move to next theme.
2. **First-Character Jump**:
   - When the user presses a letter (e.g. `'c'`, `'d'`, `'s'`), find the next theme starting with that character (case-insensitive) from current index + 1 (wrapping around).
   - Example: Pressing `'c'` jumps from `dark` to `catppuccin-latte`. Pressing `'c'` again jumps to `catppuccin-mocha`.
   - Pressing `'d'` jumps to `dark`, then `dracula`.
3. **Action Keys**:
   - `Enter` / `Space`: Confirm candidate theme and close.
   - `Escape`: Revert and close.
4. **Mouse / Pointer Interaction**:
   - Clicking a flanking card selects and centers it immediately.
   - Clicking the already-centered card confirms it.
   - Clicking the blurred backdrop cancels and closes.
   - Wheel horizontal scroll (or Shift+wheel) slides the carousel.
5. **Focus Isolation**:
   - Trap keyboard events while the overlay is mounted, preventing background editor or shortcut interference.

## Deliverable

Keyboard event handler & selection state machine powering the carousel.

## Resolution

- Implemented `useThemePickerNavigation` hook in `packages/ui/src/components/theme-preview/useThemePickerNavigation.ts`.
- Handles:
  - `ArrowLeft` / `h` and `ArrowRight` / `l` with configurable circular wrapping.
  - Single-letter quick jump (A-Z): searching forward from the active index with wrap-around, enabling rapid cycling through themes with the same initial letter.
  - `Enter` / `Space` for confirmation, `Escape` for cancellation.
  - Capture-phase global keyboard listener with `preventDefault()` and `stopPropagation()`.
- Exported via `@workspace/ui/components/theme-preview`.
- **Added 2026-09-26 (perf).** Held-key auto-repeat is paced to one step per
  `REPEAT_STEP_INTERVAL_MS` (120ms) — an OS repeat arrives every ~30ms, which
  restarted the card transitions before they could finish. Deliberate taps
  (`repeat: false`) are never throttled, so tapping stays instant; covered by
  the hook's unit test.
- Verified with unit tests in `packages/ui/src/components/theme-preview/useThemePickerNavigation.test.ts`.
