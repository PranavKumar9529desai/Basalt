# Live Preview interactions

- Status: accepted

Live Preview preserves CM6's native mouse primitives — single-click caret, double-click word, triple-click line, multi-line drag, `Shift+Click` extension, `Ctrl/Cmd+Click` multi-cursor, `Alt+Drag` rectangular selection — by keeping the DOM geometry stable under the pointer.

**Invariants:**
- **Active line requires a collapsed caret.** `makeDecorationContext` evaluates `activeLine` only when `!fullyRendered && hasFocus && state.selection.main.empty`; a multi-character or multi-line selection leaves every line in rendered preview presentation, so drag selection never triggers horizontal marker expansion or reflow. The reveal of a multiline highlight's closer rides `activeLine` and is therefore cleared during a selection or pointer hold.
- **Pointer-down hold deferral.** While the primary button is held (mousedown button 0 until window mouseup), line-wide syntax expansion (`## `, `**`, `[[`, `]]`, `> `) is deferred. Click 1 and click 2 of a double-click evaluate against identical DOM geometry and character offsets; expansion happens on mouseup only if the resulting selection is still collapsed. The trade-off is accepted: raw syntax appears on button release rather than press (50–100 ms).
- **Selection layer is never occluded.** `.cm-selectionLayer` renders `.cm-selectionBackground` at `z-index: -1`, so block decorations (code blocks, callouts) must use semi-transparent background tokens or render below it. `--sat-editor-selection` and `--sat-editor-selection-blur` are defined across all theme palettes.
- **Floating toolbar is mouse-up gated.** It stays hidden while `buttons !== 0` and mounts only on mouseup or a keyboard selection change, never in the path of an upward drag. `coordsAtPos()` and DOM positioning run inside `view.requestMeasure({ read, write })`, never directly in `ViewPlugin.update()`.
- **Link/tag hit-testing is selection-aware.** Handlers return early unless `view.state.selection.main.empty && event.detail === 1`; a drag release or double-click over a link selects rather than navigates. In edit mode raw Markdown link text under an active caret stays selectable/editable — navigation needs `Ctrl/Cmd+Click` (Obsidian/VS Code parity) or a rendered link outside the active edit line. Tag navigation follows the same collapsed-selection + primary-single-click rule.
- **One viewport and one scroll owner.** `.cm-editor` has `height: 100%`; `Host.tsx` mounts CodeMirror in `flex flex-1 min-h-0`; the redundant outer `overflow-y-auto` in `ScrollContainer.tsx` and the obsolete CodeMirror 5 `.cm-sizer` rules are removed, leaving `.cm-scroller` as the sole scroll manager and virtualization intact.

**Rejected — do not reintroduce:** expanding syntax on every `tr.selection` (caused a 15–60 px horizontal shift and `cur.pos !== start.pos`, so double-clicks registered as drag selections); evaluating `activeLine` whenever `hasFocus` (lines expanded/collapsed continuously during drags); opaque code-block backgrounds over the selection layer; an interactive toolbar mounted on the first pixel of selection with synchronous `coordsAtPos()` in an update; unguarded link/tag click navigation; a competing `overflow-y-auto` ancestor.

**Non-goals:** interactively rendered inline HTML widgets and any second scroll container; the editor package stays React-free and IPC-free.

**Verification:** `pointer-hold.test.ts`, mark-hiding tests, tag/link navigation tests and the multiline-highlight integration test assert the selection/pointer gates; editor typing stays inside the sub-16 ms frame budget with no full syntax-tree rebuild during selection gestures.
