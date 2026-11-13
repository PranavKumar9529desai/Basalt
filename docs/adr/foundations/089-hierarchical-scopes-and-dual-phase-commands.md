# ADR-089: Hierarchical Scopes & Dual-Phase Commands — Modal Isolation, Layout-Aware Key Matching, & Centralized Command Registry

- **Status:** Accepted (2026-10-27)
- **Deciders:** Basalt Core
- **Consulted:** Architecture, CodeMirror 6 Event Architecture, Chromium Input Pipeline, Chromium Runtime, Obsidian Interop

---

## Context and Problem Statement

Basalt's command dispatch and keyboard shortcut architecture (`packages/commands`, `packages/keybindings`, `apps/desktop/src/renderer/shared/commands/`) contained severe structural flaws that degraded the typing feel and broke user customizations:

1. **Conflation of Commands and Ad-Hoc Actions:**
   Core operations (`openCommandPalette`, `saveActiveFile`, `renameActiveNote`, `closeTopModal`) were registered as unmanaged "actions" in `KeybindingService` rather than first-class commands in `CommandService`. Consequently, they were excluded from `commands.json`, invisible in the Command Palette, and non-rebindable in the Hotkeys settings UI.

2. **Command Vanishing Bug in Hotkeys Settings:**
   `commandService.getCommands()` filtered all commands using `cmd.checkCallback()`. When a user opened the Hotkeys section in Settings:
   - All 12 Table commands were omitted because `hasTableCursor()` returned `false`.
   - All Editor commands were omitted when the settings search input was focused.
   - Tab commands were omitted when no tab was active.
   Commands could not be configured or assigned hotkeys while outside their active context.

3. **CodeMirror 6 Event Phase Trap & Duplicate Execution:**
   CodeMirror 6 registers `keymap.of([...historyKeymap, ...defaultKeymap])` on `view.contentDOM` in the **bubble phase**. When a user pressed `Cmd+Z`, CM6 executed `undo(view)` and called `preventDefault()`, but did **not** call `stopPropagation()`. When the event bubbled to `window`, Basalt's global listener resolved `editor:undo` and fired a second time, causing duplicate undo/redo steps.

4. **Input Focus Hijacking:**
   `editorFocused` was derived as `resolveActiveController() !== null`. If any note tab had ever been opened, `editorFocused` remained permanently `true`. When typing inside search boxes, note titles, or settings inputs, pressing `Cmd+A` (select all), `Cmd+C` (copy), `Cmd+V` (paste), `Alt+ArrowLeft`, or `F2` intercepted the keystroke and triggered background editor operations instead of native text input manipulation.

5. **European `AltGraph` Character Suppression:**
   In Chromium on Windows and Linux, the right Alt key (`AltGraph`) emits both `ctrlKey: true` and `altKey: true`. Without `getModifierState("AltGraph")` suppression, typing standard European characters (`@`, `€`, `\`, `[`, `]`, `~`, `ś`) matched application `Ctrl+Alt` shortcuts and swallowed characters.

6. **IME and Dead-Key Corruption:**
   Global listeners without composition guards intercepted `Escape`, `Enter`, and numbers `1`–`9` during CJK IME candidate selection or dead-key accent typing (`Option+e` $\to$ `é`), aborting in-flight text composition.

7. **Modal Shortcut Leaks & Stack Clobbering:**
   A flat `WhenContext = Record<string, ContextValue>` could not represent nested UI layers. Sibling modals clobbered `modalOpen = false`, leaving background tabs vulnerable to destruction (`Cmd+W`, `Cmd+N`) while settings or dialogs were active.

---

## Decision

We adopt a **Centralized Command Registry with Dual-Phase Execution** paired with a **Hierarchical Scope Tree and Layout-Aware Matcher**:

```
┌────────────────────────────────────────────────────────────────────────┐
│                              Rust (napi)                                │
│  keyboard.rs: Pre-key interception table for Chromium accelerators     │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ window 'keydown' (Capture Phase)
┌───────────────────────────────────▼────────────────────────────────────┐
│                    packages/keybindings (Core)                         │
│                                                                        │
│  ┌───────────────────────┐         ┌──────────────────────────────┐    │
│  │     ScopeManager      │         │      KeybindingResolver      │    │
│  │ - Scope stack [root..]│         │ - ScanCode + Key matching    │    │
│  │ - isolate: true       │◄────────┤ - Shifted symbol tolerance   │    │
│  │ - Escape trapping     │         │ - Strict Meta vs Ctrl        │    │
│  │ - Modal isolation     │         │ - AltGraph & IME suppression │    │
│  └───────────────────────┘         └──────────────┬───────────────┘    │
│                                                   │                    │
│                                                   ▼                    │
│                                    ┌──────────────────────────────┐    │
│                                    │        HotkeyManager         │    │
│                                    │ - hotkeys.json persistence   │    │
│                                    │ - Multi-hotkeys per command  │    │
│                                    │ - Platform glyph formatter   │    │
│                                    └──────────────┬───────────────┘    │
└───────────────────────────────────────────────────┼────────────────────┘
                                                    │ executes
┌───────────────────────────────────────────────────▼────────────────────┐
│                       packages/commands (Core)                         │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────────┐    │
│  │                       CommandRegistry                          │    │
│  │  - Single source of truth (ALL actions are commands)           │    │
│  │  - getAllCommands(): for Settings (never filtered)             │    │
│  │  - getAvailableCommands(): for Palette (checkCallback(true))   │    │
│  │  - execute(id): checkCallback(false) + try/catch safety        │    │
│  │  - Repeat gating: commandService.isRepeatable(id)              │    │
│  └────────────────────────────────────────────────────────────────┘    │
└────────────────────────────────────────────────────────────────────────┘
```

### 1. Dual-Phase `checkCallback(checking: boolean)`
- **`checking = true` (Availability query)**: Evaluated when querying commands for the Command Palette or menus. Returns whether the command *can* be executed given current state, with zero side effects.
- **`checking = false` (Execution)**: Evaluated during execution. Verifies prerequisites and immediately performs the command, returning `true` on success and `false` or `undefined` on abort.

### 2. Decoupling of Listing from Execution Guards
- **`commandService.getAllCommands()`**: Returns all registered commands unfiltered. Used by Settings $\to$ Hotkeys so all commands are always customizable.
- **`commandService.getAvailableCommands()`**: Evaluates `checkCallback(true)` to populate the active Command Palette.

### 3. Window Capture-Phase Dispatch with Input Protection
- `KeybindingListener` listens on `window` in the **capture phase** (`{ capture: true }`).
- Keystrokes are ignored if `event.isComposing`, `event.keyCode === 229`, `event.key === "Process"`, or `event.key === "Dead"`.
- If `isInputFocused()` is true, commands guarded by `when: "editorFocused"` are bypassed, preserving native input selection (`Cmd+A`) and clipboard operations (`Cmd+C`, `Cmd+V`, `Cmd+X`).
- `event.preventDefault()` is called **if and only if** the command actually executed (`execute() === true`).

### 4. Hierarchical Scope Stack for Modal Isolation
- Modals, overlays, and palettes push a child `Scope` onto `ScopeManager.stack` with `isolate: true`.
- Modals register local handlers (such as `Escape`) that trap keys and close the modal.
- When an isolated scope is active, unhandled keystrokes do not fall through to background document commands (`Cmd+W`, `Cmd+N`).
- `ScopeManager.handleKey` directly walks the stack in reverse order without stale pointer leaks.

### 5. Layout-Aware Hotkey Matcher & Platform Formatter
- Handles shifted punctuation layout-insensitively (e.g. `CmdOrCtrl++` matches `Shift+=` on standard keyboards; `CmdOrCtrl+Shift+\` matches `|`).
- Strictly separates `metaKey` from `ctrlKey` on macOS.
- `formatHotkey(key)` renders platform-accurate glyphs (`⌘⇧P` on macOS vs `Ctrl+Shift+P` on Windows/Linux).
- Key customizations persist to `.basalt/hotkeys.json` with multi-hotkey array support, deprecating webview `localStorage`.

---

## Consequences & Invariants

1. **All user-triggerable actions are Commands:** Never use `registerAction` for new features; add command metadata to `commands.json` and register via `commandService.registerCommand`.
2. **Settings UI must read `getAllCommands()`:** Never call `getCommands()` to populate configuration tables.
3. **Modals must use `pushScope`:** Always push an isolated scope on mount and pop it on unmount to trap `Escape`.
4. **Never intercept during IME composition:** Any global key handler must verify `!shouldIgnoreKeyboardEvent(e)` before evaluating key combinations.
