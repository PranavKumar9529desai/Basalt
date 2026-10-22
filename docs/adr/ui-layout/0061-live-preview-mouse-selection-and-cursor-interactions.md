# ADR-061: Live Preview Mouse Selection and Cursor Interaction Architecture

## Status
Accepted

## Context
Basalt's Markdown editor builds on CodeMirror 6 with a single-pass Live Preview decoration engine (`livePreviewField`). While CM6 natively supports standard editor mouse primitives—single-click caret positioning, double-click word selection, triple-click line selection, multi-line drag selection, `Shift+Click` extension, `Ctrl/Cmd+Click` multi-cursor, and `Alt+Drag` rectangular selection—these interactions broke under Live Preview in Basalt due to five coupled failure modes:

1. **Mid-gesture DOM mutation and horizontal text shift**: On `mousedown` (Click 1), CM6 dispatches `select.pointer`. `livePreviewField.update` treated every `tr.selection` as a non-lazy change, triggering a synchronous full decoration rebuild. This marked the clicked line as `activeLine`, expanding hidden Markdown markers (`## `, `**`, `[[`, `]]`, `> `) from `display: none` to visible inline text and replacing list/inline widgets with raw syntax *before* `mouseup` or the second click of a double-click occurred. The resulting 15–60px horizontal shift changed the document offset under the cursor (`cur.pos !== start.pos`), causing double-clicks to register as multi-word drag selections. Additionally, `context.ts` computed `activeLine` whenever `hasFocus` was true, expanding and collapsing lines continuously as the cursor crossed line boundaries during drag selections.
2. **Occlusion of simulated selection layer (`z-index: -1`)**: `drawSelection()` hides native browser `::selection` and renders `.cm-selectionBackground` inside `.cm-selectionLayer` at `z-index: -1` behind document flow. Opaque backgrounds on `.cm-line.cm-live-code` (`var(--sat-editor-code-bg)`) painted over the negative z-index, making selection highlights completely invisible inside code blocks.
3. **Floating toolbar drag-interception & synchronous reflow**: `FloatingToolbarPlugin.update()` mounted `.cm-floating-toolbar` (`pointerEvents: "auto"`, `zIndex: 50`) on the first pixel of selection during active mouse movement (`buttons === 1`), placing an interactive overlay directly in the path of upward drag selections and invoking `view.coordsAtPos()` synchronously inside `ViewPlugin.update()`.
4. **Unguarded link and tag click navigation**: Event listeners for `[[WikiLinks]]` and `#tags` intercepted raw `click` events without checking `view.state.selection.main.empty` or verifying single-click (`event.detail === 1`), causing drag-selection releases and double-clicks over links to trigger note navigation instead of selection.
5. **Scroll container hierarchy mismatch**: `.cm-editor` lacked `height: 100%` in base styling, `ScrollContainer.tsx` added a competing `overflow-y-auto` ancestor wrapper, and base styling retained an obsolete CodeMirror 5 `.cm-sizer` selector absent from CM6.

## Decision

We establish five architectural invariants governing mouse, selection, and Live Preview interaction:

### 1. Pointer-Gated Live Preview Syntax Reveal
- **Active line requires collapsed selection**: `makeDecorationContext` restricts `activeLine` evaluation to collapsed carets:
  ```ts
  activeLine: !fullyRendered && hasFocus && state.selection.main.empty
    ? doc.lineAt(headPos)
    : null
  ```
  Selecting a multi-character or multi-line range leaves all lines in rendered preview presentation, eliminating geometry churn during drag selection.
- **Pointer-down hold deferral**: While a primary mouse button is pressed (`mousedown` with `event.button === 0` until window `mouseup`), line-wide syntax expansion is deferred. Click 1 and Click 2 of a double-click evaluate against identical DOM geometry and character offsets. Active line syntax expands only upon `mouseup` if the resulting selection remains collapsed.

### 2. Selection Layer Stacking & Visibility
- `.cm-selectionLayer` must never be occluded by line backgrounds. Block decorations (code blocks, callouts) must use semi-transparent background tokens or render below `.cm-selectionLayer`.
- Explicit `--sat-editor-selection` and `--sat-editor-selection-blur` CSS tokens must be defined across all theme palettes in `packages/theme`.

### 3. Mouse-Up Gated Floating Toolbar
- `FloatingToolbarPlugin` tracks pointer interaction. The toolbar remains hidden while pointer buttons are held down (`buttons !== 0`) and mounts only on `mouseup` or keyboard selection changes.
- Geometry queries (`coordsAtPos`) and toolbar DOM positioning must run inside `view.requestMeasure({ read, write })` rather than directly in `ViewPlugin.update()`.

### 4. Selection-Aware Link & Tag Hit-Testing
- Link and tag click handlers must verify that the selection is collapsed and the click is a primary single click before initiating navigation:
  ```ts
  if (!view.state.selection.main.empty || event.detail !== 1) return false;
  ```
- In edit mode (`live`), raw Markdown link text under an active caret remains selectable and editable. Direct navigation requires `Ctrl/Cmd+Click` (Obsidian and VS Code parity) or clicking rendered links outside the active edit line.

### 5. Unified Viewport & Sole Scroll Owner
- `.cm-editor` owns full pane height (`"&": { height: "100%" }`).
- `Host.tsx` mounts CodeMirror in a flex container (`flex flex-1 min-h-0`).
- Redundant outer `overflow-y-auto` in `ScrollContainer.tsx` is removed so `.cm-scroller` is the sole scroll manager.
- Obsolete `.cm-sizer` CSS rules are removed.

## Consequences

- **Pros**: Restores Obsidian- and VS Code-grade mouse ergonomics (word double-click, line triple-click, fluid drag-selection across lines, column selection, and multi-cursor clicks) with zero DOM jumping under the pointer.
- **Pros**: Eliminates redundant full syntax-tree rebuilds during mouse drags, preserving sub-16ms frame budgets during selection gestures.
- **Trade-off**: When single-clicking a line to edit, raw Markdown syntax appears on mouse button release (`mouseup`) rather than button press (`mousedown`). This 50–100ms difference is imperceptible to humans during normal typing while preventing text displacement under the cursor.
