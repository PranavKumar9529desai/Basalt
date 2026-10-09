# T5: Command, Modal Shell & Integration

- **Type**: task
- **Status**: closed
- **Blocked by**: [T2: Coverflow 3D Perspective Stage](T2-coverflow-3d-stage.md), [T3: Live-Morphing Controller & Revert Machine](T3-live-morphing-controller.md), [T4: Navigation & Input Engine (Arrows + Type-to-Jump)](T4-navigation-and-input-engine.md)

## Question

How should the theme picker modal be integrated into Basalt's command system, lazy overlay registry, and Settings Appearance page without impacting startup performance?

## Context & Details

Architecture compliance:

1. **Command Registration**:
   - Register command `"theme:open-picker"` with title `"Open theme picker"` in the command registry (`packages/commands/src/commands.json` or dynamic registration).
   - Show in Command Palette (`Cmd/Ctrl+P`).
   - Default hotkey: can be assigned later or registered cleanly.
2. **Lazy Overlay in `Overlays.tsx`**:
   - Per ADR-013 (desktop-tier startup performance), the ThemePicker modal component must be dynamically loaded with `React.lazy()` and `Suspense` inside `apps/tauri/src/app-shell/Overlays.tsx`.
   - Zero byte impact on first-paint bundle.
3. **Trigger from Settings**:
   - In Settings > Appearance (`apps/tauri/src/features/settings/lib/specs/appearance.ts` and `apps/tauri/src/features/settings/components/sections/`), add a launcher button: e.g. "Browse Themes (Carousel)..." alongside or augmenting the simple dropdown.
4. **Modal Shell Design**:
   - Full-window fixed overlay with blurred/dimmed backdrop (`backdrop-blur-md bg-black/40`).
   - Esc / Enter hints displayed unobtrusively at the bottom:
     `[← / →] Navigate   [A-Z] Quick Jump   [↵ Enter] Apply   [Esc] Cancel`.

## Deliverable

Full integration wiring into `Overlays.tsx`, command service, and settings appearance section.

## Resolution

- Registered `"theme:open-picker"` command in `packages/commands/src/commands.json` under Appearance category with `IconPalette`.
- Registered command execution handler in `apps/tauri/src/features/settings/lib/commands.ts`.
- Integrated `ThemePickerModal` via `React.lazy()` and `<Suspense>` in `apps/tauri/src/app-shell/Overlays.tsx` (ADR-013 compliant; zero startup bundle cost).
- Updated Appearance settings specs in `apps/tauri/src/features/settings/lib/specs/appearance.ts` with carousel search keywords and description hint.
- Implemented full `ThemePickerModal` with header, 3D carousel stage, live morphing synchronization, safety unmount cleanup, and bottom keyboard shortcut badges.
- Comprehensive unit tests verified in `ThemePickerModal.test.tsx`.
- All gates green (`oxlint` 0 errors, `tsc --noEmit` 0 errors).
