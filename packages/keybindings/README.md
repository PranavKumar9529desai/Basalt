# @workspace/keybindings — KeybindingService

Pure TypeScript keyboard shortcut registry and dispatcher for Basalt. Resolves
the hotkeys declared with commands, evaluates `when` clauses against a context
map, and on keydown runs a registered **action** or delegates to
`@workspace/commands`' `CommandService.execute()`.

Depends on `@workspace/commands` and `@workspace/utils`; no React, no host
runtime, no feature imports.

## Responsibility

- Resolves global hotkeys declared with their commands in the command manifest
- Matches `KeyboardEvent` against bindings, honoring modifiers + `when` context
- Dispatches to the command named by the binding
- Owns the hierarchical scope stack for modal isolation (`pushModalScope`)
- Persists per-command hotkey overrides through a `HotkeyPersistence` seam
  (`.basalt/hotkeys.json` in the app)

## Architecture

```
packages/keybindings/
├── types.ts                    # Keybinding, Hotkey, ParsedHotkey, WhenContext
├── hotkey-parser.ts            # parseHotkey (hotkey string → matcher, handles '+')
├── hotkey-grammar.ts           # grammar helpers
├── matcher.ts                  # layout-aware matching, AltGraph & IME composition guards
├── scope.ts                    # Scope + ScopeManager (hierarchical scope tree for modals)
├── formatter.ts                # formatHotkey ('⌘⇧P' on macOS vs 'Ctrl+Shift+P' on Win/Linux)
├── when-parser.ts              # when-clause compiler → evaluator closures
├── keybinding-service.ts       # KeybindingService class + createKeybindingService
├── command-contribution.ts     # owner-scoped ContributionHost for declarations
├── command-declaration-services.ts # CommandDeclarationServices adapter
└── pure.ts, index.ts           # public barrel
```

## Public API

```ts
import {
  KeybindingService,
  createKeybindingService,
  createScopeManager,
  ContextKey,
  parseHotkey,
  formatHotkey,
} from "@workspace/keybindings/pure";
```

### Service

| Method | Purpose |
| --- | --- |
| `register(binding)` | Add a binding at runtime |
| `unregister(key)` | Remove a binding by its `key` string |
| `setCustomBinding(commandId, key)` / `unbind(commandId)` / `resetBinding(commandId)` | Per-command override lifecycle |
| `pushScope(scope?, name?, isolate)` | Push a hierarchical scope onto the active stack |
| `popScope(scope?)` | Pop a scope from the stack |
| `pushModalScope(name?, onEscape?)` | Push an isolated modal scope with ref-counted `ContextKey.ModalOpen`; returns `IDisposable` |
| `getScopeManager()` | Access the hierarchical `ScopeManager` |
| `setContext(key, value)` / `updateContext(values)` / `removeContext(key)` | Update `when` context values |
| `getContext()` | Snapshot of the current context |
| `evaluateWhen(when?)` | Evaluate a when clause against context |
| `resolve(event)` | Find the matching binding against context, or `null` |
| `execute(binding)` | Run the binding's command/action; returns `boolean` |
| `handleKeydown(event)` | Resolve + execute; handles scopes, repeat gating, and inputs |
| `resetForVaultSwitch()` | Clear context, ref counts and scopes; reload persisted overrides |

`handleKeydown` runs in the window **capture phase** (`{ capture: true }`). It:

1. Ignores already `defaultPrevented` events and `shouldIgnoreKeyboardEvent(e)` —
   in-flight IME composition (`isComposing`, `keyCode 229`), dead keys (`Dead`),
   and standalone modifiers are never intercepted.
2. Evaluates the hierarchical `ScopeManager` stack first (an active modal
   trapping `Escape` or its own bindings).
3. Enforces modal isolation — an isolated scope stops unhandled keystrokes from
   leaking to background bindings unless the binding opts into
   `bypassIsolation`.
4. Protects input elements — when focused inside an input/textarea, editor
   `when` context is cleared and native editing keys are not hijacked.
5. Only calls `event.preventDefault()` if the command actually executed.
6. Checks `commandService.isRepeatable(command)` before allowing auto-repeat.

### Binding schema

Each entry is a `Keybinding`, declared with its command:

```json
{ "key": "CmdOrCtrl+F", "command": "search:open" }
{ "key": "CmdOrCtrl+P", "command": "command-palette:open" }
{ "key": "CmdOrCtrl+B", "command": "editor:bold", "when": "editorFocused" }
```

- `key` — combination, e.g. `"CmdOrCtrl+F"`, `"Escape"`
- `command` — id of the command to execute; every first-party binding targets a command
- `when` — optional context gate; absent = always active

Resolution: among key-matching bindings, one whose `when` clause evaluates true
wins over an unconditional same-key binding; unconditional bindings act as the
fallback when no `when` clause matches.

### Modifier semantics

| Specified | Matches (macOS) | Matches (Win/Linux) | Notes |
| --- | --- | --- | --- |
| `CmdOrCtrl` / `mod` | `metaKey` only | `ctrlKey` only | Canonical cross-platform form |
| `Cmd` / `Meta` | `metaKey` only | `metaKey` (Win/Super) | Strictly checks `metaKey && !ctrlKey` |
| `Ctrl` | `ctrlKey` only | `ctrlKey` only | Strictly checks `ctrlKey && !metaKey` |
| `Shift` | `event.shiftKey` | `event.shiftKey` | Shifted symbols matched layout-aware |
| `Alt` / `Option` | `event.altKey` | `event.altKey` | `AltGraph` suppressed |

The key portion matches `KeyboardEvent.key` (lowercased), with layout-aware
tolerance for shifted symbols (e.g. `CmdOrCtrl++` matches `Shift+=`).

### Modal isolation

`OverlayHost` owns modal keymap scopes centrally: opening any overlay pushes an
isolated scope via `pushModalScope` (ref-counting `ContextKey.ModalOpen` across
siblings) and registers the overlay's `Escape` handler, disposing the scope
when that overlay closes. Background shortcuts (`Cmd+W`, `Cmd+N`, …) cannot
fire while any modal is open; modal-local bindings and LIFO/nested popup Escape
deferral still work. Individual modals must not push duplicate scopes or mutate
`ModalOpen` themselves.

```ts
const scope = keybindings.pushModalScope("overlay:settings", () => {
  closeSettings();
  return true;
});
// on overlay close:
scope.dispose();
```

The recorder UI (Settings → Hotkeys) also pushes an isolated scope while
capturing a shortcut and ignores `defaultPrevented`/composing events so it can
never trigger a background command.

### When-clause semantics

`when` clauses compile once into evaluator closures.

- Absent / empty → unconditional.
- `"key"` → active when `context[key] === true`.
- `"!key"` → active when `context[key] !== true`.
- `"a && b"`, `"a || b"`, `"!"`, and parentheses compose freely.
- `"key == 'value'"` / `"key != 'value'"` compare a typed context value.

A clause with a syntax error is treated as never matching; a warning is logged
at compile time.

### Platform key formatting

```ts
import { formatHotkey } from "@workspace/keybindings/pure";

formatHotkey("CmdOrCtrl+Shift+P"); // "⌘⇧P" on macOS, "Ctrl+Shift+P" on Windows/Linux
```

See [ADR-090](../../docs/adr/foundations/0090-workspace-lifecycle.md) —
hierarchical scopes, modal isolation, and layout-aware key matching.

## Adding a new hotkey

1. Add the command's metadata to `packages/commands/src/commands.json` and its
   default keybinding to the command's declaration in the owning contribution
   list.
2. If the binding should only fire in a context, add a `when` clause and set
   that context key from the owning host/vault service.
