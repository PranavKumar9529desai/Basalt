# App Zoom (`Ctrl++`/`-`/`0`) & Editor `Ctrl + MouseWheel` Font Zoom Spec

## 1. Problem & Current State

1. **Disabled native zoom shortcuts**: [`apps/desktop/src/main/window.ts`](../apps/desktop/src/main/window.ts#L11) calls `Menu.setApplicationMenu(null)`, which removes Electron's default `View` menu roles (`zoomIn`, `zoomOut`, `resetZoom`). No renderer commands or keybindings exist for zooming.
2. **DOM-level CSS `zoom` instead of engine zoom**: [`appearance-effects.ts`](../apps/desktop/src/renderer/features/settings/lib/appearance-effects.ts#L80-L82) applies `document.documentElement.style.setProperty("zoom", String(zoomLevel / 100))`. While Chromium supports CSS `zoom`, DOM-level `zoom` can introduce sub-pixel blurriness and coordinate/canvas quirks compared to Chromium's native `webFrame.setZoomFactor()`.
3. **No dedicated editor font size setting or wheel zoom**: `--sat-editor-font-size` defaults to `16px` in [`globals.css`](../packages/ui/src/styles/globals.css#L133) and drives [`packages/editor/src/styling/base.ts`](../packages/editor/src/styling/base.ts#L14) (with headings and code scaled in `em` via [`editor.css`](../packages/ui/src/styles/editor.css#L48-L198)), but there is no persisted `editorFontSize` setting or `Ctrl + MouseWheel` handler.

_Explicitly out of scope / preserved_:
- `fontSize` in [`appearance.ts`](../apps/desktop/src/renderer/features/settings/lib/specs/appearance.ts#L128-L136) continues to control the permanent `<html>` base `font-size` (`12–24px`, default `14px`) for `rem`-based UI typography.
- Graph camera zoom in [`cameraKeys.ts`](../apps/desktop/src/renderer/features/graph/lib/cameraKeys.ts#L22-L24) uses bare `+`/`=`/`-` without `Ctrl` and remains untouched.

---

## 2. Architecture & Module Contracts

### 2.1 Preload Bridge (`webFrame.setZoomFactor`)
- **File**: [`apps/desktop/src/preload/index.ts`](../apps/desktop/src/preload/index.ts) (and `window.basalt` type declarations).
- Expose:
  - `setZoomFactor(factor: number): void` → delegates to `webFrame.setZoomFactor(factor)` (already imported in `preload/index.ts`).
  - `getZoomFactor(): number` → delegates to `webFrame.getZoomFactor()`.
- **Renderer application**: In [`appearance-effects.ts`](../apps/desktop/src/renderer/features/settings/lib/appearance-effects.ts), replace `document.documentElement.style.setProperty("zoom", ...)` with `window.basalt?.setZoomFactor(zoomLevel / 100)` inside `useLayoutEffect`, guarding cleanly when `window.basalt?.setZoomFactor` is absent (e.g., jsdom tests).

### 2.2 Persisted Settings (`zoomLevel` & `editorFontSize`)
- **Files**: [`settings-data.ts`](../apps/desktop/src/renderer/features/settings/lib/settings-data.ts), [`appearance.ts`](../apps/desktop/src/renderer/features/settings/lib/specs/appearance.ts), [`appearance-effects.ts`](../apps/desktop/src/renderer/features/settings/lib/appearance-effects.ts).
- **`zoomLevel`**:
  - Default: `100` (percentage).
  - Bounds: `50`–`200` (widened from `80`–`150`).
  - Settings slider step: `5`.
  - Keyboard shortcut step: `10` (clamped to `[50, 200]`); reset sets `100`.
- **`editorFontSize`** (new setting):
  - Default: `16` (`px`).
  - Bounds: `10`–`36` (`px`), step `1`.
  - Exposed in Appearance settings alongside `fontSize`.
  - Applied in `AppearanceEffects` via `document.documentElement.style.setProperty("--sat-editor-font-size", `${editorFontSize}px`)` (or removing the override when equal to `16` / keeping it explicit).

### 2.3 First-Party Commands & Keybindings (`Ctrl++` / `Ctrl+-` / `Ctrl+0`)
- **`@workspace/keybindings` readiness**:
  - [`hotkey-grammar.ts`](../packages/keybindings/src/hotkey-grammar.ts#L47-L62) already parses `"CmdOrCtrl++"`.
  - [`matcher.ts`](../packages/keybindings/src/matcher.ts#L86-L97) already matches `targetKey === "+"` against both `event.key === "+"` (with `Shift`) and `event.key === "="` (without `Shift`), as well as `NumpadAdd`.
- **Commands**: Register three first-party commands in [`apps/desktop/src/renderer/shared/commands/`](../apps/desktop/src/renderer/shared/commands/):
  - `view:zoom-in` — `"Zoom in"`, default hotkey `CmdOrCtrl++`, increments `zoomLevel` by `10` (clamped to `200`).
  - `view:zoom-out` — `"Zoom out"`, default hotkey `CmdOrCtrl+-`, decrements `zoomLevel` by `10` (clamped to `50`).
  - `view:zoom-reset` — `"Reset zoom"`, default hotkey `CmdOrCtrl+0`, sets `zoomLevel` to `100`.
  - `view:reset-editor-font` — `"Reset editor font size"`, resets `editorFontSize` to `16`.
- **Input & modal focus behavior**: All three shortcut commands mark `bypassIsolation: true` so they execute everywhere in the app—including when focus is inside `<input>`, `<textarea>`, isolated Settings modals, or the CodeMirror editor.

### 2.4 Editor `Ctrl + MouseWheel` Font Zoom
- **Scope**: Active only on `wheel` events inside `.cm-editor` (ignored over sidebars, tabs, modals, or other chrome).
- **Modifiers**: Triggers when `event.ctrlKey || event.metaKey` (supporting `Ctrl + Scroll` on Windows/Linux, `Cmd/Ctrl + Scroll` on macOS, and Chromium trackpad pinch-to-zoom which dispatches `wheel` with `ctrlKey: true`).
- **Event handling**:
  - Register as a non-passive `wheel` listener (`{ passive: false }`) so `event.preventDefault()` prevents document scrolling when zooming.
  - Accumulate `event.deltaY` with a step threshold so both notched mouse wheels and high-resolution trackpads step `editorFontSize` smoothly by `1px` within `[10, 36]` and persist to settings.

### 2.5 Zoom Indicators (Transient HUD + Persistent Status Bar Pills)
- **Transient HUD pill** ([`Overlays.tsx`](../apps/desktop/src/renderer/app-shell/Overlays.tsx)): Show a brief, auto-fading floating pill whenever zoom changes via keyboard shortcut, status-bar reset, or `Ctrl + MouseWheel`:
  - App zoom: displays percentage (e.g., `120%`).
  - Editor font zoom: displays pixel size (e.g., `18px`).
  - Auto-dismisses after `1200ms` and resets its timer on consecutive zoom steps.
- **Persistent status-bar pills** ([`StatusBar.tsx`](../apps/desktop/src/renderer/app-shell/StatusBar.tsx)): When `zoomLevel !== 100` or `editorFontSize !== 16`, show clickable reset pills in the status bar (`view:zoom-reset` / `view:reset-editor-font`).
- Follows Basalt frontend rules: `--sat-*` tokens only, `sat-type-*` typography, `@workspace/ui` primitives, no raw `<button>` or ad-hoc pixel sizes.

---

## 3. Verification Plan

1. **Unit & Integration Tests** (`bun run test:bounded -- ...`):
   - Settings bounds/clamping for `zoomLevel` (`50–200`) and `editorFontSize` (`10–36`).
   - `AppearanceEffects` calls `window.basalt.setZoomFactor(zoomLevel / 100)` and sets `--sat-editor-font-size`.
   - Command execution for `view:zoom-in`, `view:zoom-out`, `view:zoom-reset` (including while an `<input>` or `.cm-content` is focused).
   - Editor `Ctrl + MouseWheel` delta accumulation, clamping, `preventDefault()`, and ignoring wheel events outside `.cm-editor`.
2. **Lint & Typecheck**:
   - `bun run lint`
   - `cd apps/desktop && bun run typecheck`
3. **Behavioral Probe** (live app via `agent:dev` / `agent:call`):
   - Verify `Ctrl+=`, `Ctrl+Shift+=`, `Ctrl+-`, `Ctrl+0` update `webFrame.getZoomFactor()` and show the transient indicator.
   - Verify `Ctrl + MouseWheel` inside an editor pane updates `--sat-editor-font-size` without changing `webFrame.getZoomFactor()`.
