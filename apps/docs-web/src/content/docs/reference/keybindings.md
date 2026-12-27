---
title: "Keybindings Reference"
description: "Reference for Basalt's keybinding engine (packages/keybindings/src/): hotkey syntax, when clauses, resolution order, modal scopes, and per-vault overrides."
section: reference
archetype: reference
order: 2
group: "Reference"
---
Default shortcuts for every command are listed in the [Commands Reference](/docs/reference/commands).

---

## Hotkey Syntax

A hotkey is a `+`-separated sequence of modifier tokens followed by one key token:

```text
CmdOrCtrl+Shift+P
Alt+ArrowLeft
Shift+Alt+ArrowUp
F2
CmdOrCtrl++
```

### Modifiers

Modifier matching is case-insensitive. Unknown modifier tokens make the binding invalid (it logs a warning and never matches).

| Accepted spelling | Meaning |
| :--- | :--- |
| `CmdOrCtrl`, `Mod` | `Meta` on macOS, `Ctrl` on other platforms |
| `Cmd`, `Meta` | `Meta` explicitly on every platform |
| `Ctrl`, `Control` | `Ctrl` explicitly on every platform |
| `Alt`, `Option`, `Opt` | `Alt` |
| `Shift` | `Shift` |

`CmdOrCtrl` means **Command** on macOS and **Control** elsewhere. Explicit `Ctrl` is not remapped on macOS, and explicit `Cmd`/`Meta` is preserved on non-macOS platforms.

### Key tokens

Canonical key matching is case-insensitive and recognizes these aliases:

| Alias group | Canonical key |
| :--- | :--- |
| `Enter`, `Return` | `enter` |
| `Escape`, `Esc` | `escape` |
| `Backspace` | `backspace` |
| `Tab` | `tab` |
| `Space`, `Spacebar` | space (`" "`) |
| `ArrowLeft`, `Left` | `arrowleft` |
| `ArrowRight`, `Right` | `arrowright` |
| `ArrowUp`, `Up` | `arrowup` |
| `ArrowDown`, `Down` | `arrowdown` |
| `Delete`, `Del` | `delete` |

Single characters are matched by their lowercased character. `+` has special splitting rules: a literal `+` binding is written `"+"`, and a chord ending in `++` (such as `CmdOrCtrl++`) parses the trailing `+` as the key with the preceding tokens as modifiers. A chord ending in a single `+` has an empty key and is invalid.

### Matching details

- Matching requires the Ctrl/Meta/Alt booleans to match the parsed binding exactly.
- Shift is required when present. For symbols produced with Shift, matching allows the shifted symbol or its base key where noted: `+` matches event key `+` or `=` (including `CmdOrCtrl++` on `=`), and `|` is accepted for `\` when Shift is bound.
- The window's AltGraph state suppresses matching (European keyboards report Ctrl+Alt), unless explicitly handled outside this matcher; normal typing is not intercepted.
- In-flight IME composition, dead-key initiation (`Dead`), process keys (`Process`, `which === 229`), and bare modifier keydowns (`Control`, `Shift`, `Alt`, `Meta`, `AltGraph`) are ignored.
- Invalid hotkeys never match and produce a console warning when prepared.

Formatting uses platform labels: macOS formats `⌃⌥⇧⌘` prefix order with symbols (`↵`, `⌫`, `⇥`, `←`, `→`, `↑`, `↓`), while other platforms format `Ctrl+Alt+Shift+Win+Key`.

---

## `when` Clauses

A binding may carry a `when` expression evaluated against the keybinding context map.

```text
editorFocused
!editorFocused
editorFocused && editorHasSelection
viewMode == 'reading' || modalOpen
```

Grammar:

```text
expression ::= or
or         ::= and { '||' and }*
and        ::= term { '&&' term }*
term       ::= '!' term | primary
primary    ::= '(' expression ')' | comparison
comparison ::= key | key '==' value | key '!=' value
value      ::= quoted-string | number | 'true' | 'false' | word
key        ::= [A-Za-z0-9_.-]+
```

- A bare key is true only when its context value is exactly boolean `true`.
- `==` / `!=` compare typed values: booleans, numbers, or strings (quoted strings support backslash escapes).
- An empty/absent `when` is unconditional.
- A malformed clause or any key not in the context catalogue makes the binding **never match** (and logs a warning). It cannot fire accidentally.
- Operator keywords are symbolic (`&&`, `||`, `!`, `==`, `!=`); word forms such as `AND`/`OR` are not part of this grammar.

### Context catalogue

| Context key | Type | Set by |
| :--- | :--- | :--- |
| `editorFocused` | boolean | Active-editor context sync; forced to `false` while a non-editor input/textarea/contenteditable is focused |
| `modalOpen` | boolean | Ref-counted by `pushModalScope`; true while one or more modal scopes are open |
| `viewMode` | string/value | Catalogued for clauses; no first-party writer in the current shell was found setting it, so comparisons evaluate false unless a host/test updates context |
| `editorHasSelection` | boolean | Catalogued for clauses; no first-party writer in the current shell was found setting it, so bare tests/equality are true/false only if context is updated externally |

The current shell actively publishes `editorFocused` and `modalOpen`. Unknown keys are not treated as false silently — they mark the clause broken and never match.

---

## Resolution Order

When a keydown reaches `KeybindingService.handleKeydown`:

1. **Scope stack first.** The topmost scope's registered bindings are checked (for example an isolated modal's Escape handler). Scope bindings are checked from the top of the stack downward. An isolated scope stops fallthrough to parent/background scopes.
2. **Context adjustment.** If focus is in an input, textarea, or non-editor contenteditable, `editorFocused` is evaluated as `false` for this keypress.
3. **Candidate matching.** All prepared bindings matching the hotkey are collected. Broken when clauses, commands no longer registered, and actions no longer registered are skipped.
4. **When-clause precedence.** First, candidates with a `when` clause that evaluates true are checked in candidate order and the first is returned. Only if none match are unconditional candidates checked in order. So an active conditional binding beats an unconditional binding; collisions are allowed and resolved by registration order within the winning pass.
5. **Isolation.** If the current scope is isolated and the matched binding does not opt into `bypassIsolation`, the event is not handled.
6. **Repeat gating.** Held-key repeats only execute commands marked `repeatable`; non-repeatable commands are ignored on repeat.
7. **Input protection.** While an input is focused, an unconditional binding whose key contains `arrow`, or is `F2` or `Escape`, does not fire from the input.
8. The command/action executes; on success the DOM event is prevented.

A binding can also be registered as an action (not a command); the same matching rules apply.

---

## Modal Scopes

`pushScope` / `popScope` manage the scope stack. `pushModalScope(name?, onEscape?)` pushes an **isolated** modal scope and optionally registers an Escape handler on it. Modal scopes are ref-counted for the `modalOpen` context: `modalOpen` becomes true when the first modal scope opens and false only after the last modal scope pops or disposes. Commands that must work inside modals can declare `bypassIsolation`; ordinary background commands do not leak through an isolated modal.

---

## Custom Overrides & Persistence

Defaults are registered by command declarations (`defaultKeybinding` / `defaultBindings` with optional `when`). Only three required defaults are centrally validated: `command-palette:open` → `CmdOrCtrl+P`, `app:new-file` → `CmdOrCtrl+N`, and `app:new-drawing` → `CmdOrCtrl+Shift+D`.

Overrides are stored **per vault** at:

```text
<vault>/.basalt/hotkeys.json
```

The file is a JSON array of entries:

```json
[
  { "command": "app:open-settings", "hotkeys": ["CmdOrCtrl+,"] },
  { "command": "tabs:toggle-pin", "hotkeys": [] }
]
```

- An entry with a non-empty `hotkeys` array provides custom hotkey(s). The service's custom setter stores one key per command; when a command already has a default binding, the first custom key replaces that default key.
- An entry with an empty `hotkeys` array (`[]`) **unbinds** the command; there is no fallback to its default.
- Commands not mentioned use their declared defaults.
- Loading filters malformed entries and invalid hotkeys; `load_hotkeys` returns `[]` when the file is absent and returns a validation error if the JSON itself is invalid.
- Saving writes pretty-printed JSON through `save_hotkeys`; a vault-less state makes load/save a no-op returning `[]`/success.

### Editing behavior

- `setCustomBinding(commandId, key)` validates the hotkey and command, replaces the command's custom binding with that key, unregisters an explicit unbind, persists, and returns an optional `conflict` command ID if another command already uses the same key/modifier identity. **Conflicts are allowed**; resolution still follows the when-clause/registration-order rules above.
- `unbind(commandId)` removes the binding entirely and persists an empty `hotkeys` entry.
- `resetBinding(commandId)` removes custom/unbound state so the declared default applies again.
- Persistence reloads on vault switches; pending async loads are generation-checked so a stale load cannot overwrite a newer vault's bindings.
- Conflicts checked by the service compare canonical key identity (key + platform-resolved Ctrl/Meta + Shift/Alt), ignoring `when` clauses.

## Related Reference

- [Commands Reference](/docs/reference/commands) — all command IDs, names, categories, and default shortcuts.
- [Settings Reference](/docs/reference/settings) — application/vault settings and where they persist.

