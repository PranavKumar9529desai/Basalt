# ADR-066: Multi-Pane Document Authority & Transaction Forwarding

- **Status:** Accepted (Implemented 2026-10-17)
- **Deciders:** Basalt Core
- **Consulted:** Architecture, Frontend Editor, CodeMirror 6, Tabs Store

---

## Context and Problem Statement

Basalt supports splitting the workspace into multiple editor panes (`splitActivePane("vertical" | "horizontal")` in `tabs/store/core/panes.ts`). When a note is split, the following sequence occurs:
1. `splitActivePane` mints a fresh opaque tab ID (`newTabId()`) for the clone and `splitLeaf` attaches it to the new pane; it points at the identical file `path`.
2. Each pane mounts an `<EditorView>` and executes `useEditor(tab, paneId)`, creating an independent `EditorController` instance.
3. Each `EditorController` maintains private, isolated state: `statesRef: Map<string, EditorState>`, `dirtyRef: Set<string>`, and `saveTimer: ReturnType<typeof setTimeout> | null`.
4. On mount, Pane 2 executes a cold disk read (`this.io.readFile(t.path)`). If Pane 1 has uncommitted in-memory edits awaiting its debounced autosave, Pane 2 immediately mounts with **stale text from disk**.

### The Silent Last-Write-Wins (LWW) Data Loss
- When the user types in Pane 1, only Pane 1's local `EditorState` updates. Pane 2 receives zero events.
- After a 300ms pause, Pane 1 invokes `save_note`.
- In Rust (`commands/files.rs:write_note`), the path is registered in `self_writes` before writing to disk (ADR-063 contract).
- The filesystem watcher consumes the self-write marker and suppresses the external file change event. host emits nothing back to the webview.
- Pane 2 never discovers that the disk content changed.
- When the user focuses Pane 2, types a single character, or closes the pane, Pane 2 flushes its stale `EditorState` to disk, **silently overwriting and permanently destroying all edits made in Pane 1**.

---

## Evaluation of CodeMirror 6 Multi-View Models

1. **Shared `EditorState` (Impossible):**
   In CodeMirror 6, `EditorState` is an immutable snapshot coupling document text (`Text`), selection (`EditorSelection`), facets, and view-plugin states. Marijn Haverbeke has explicitly confirmed that two views cannot share an `EditorState`; independent cursor movements, scrolling, and DOM transactions would collide immediately.
2. **Monaco-style `DocumentModel` (High Friction / Mismatch):**
   Monaco separates `ITextModel` from `ICodeEditor`. CM6 does not. In CM6, the document is an internal, immutable rope (`Text`) within `EditorState`. Extracting a detached model forces full document replacements (`view.dispatch({ changes: ... })`) on external changes, destroying selection, fold state, undo history, and syntax parser trees.
3. **`@codemirror/collab` (Overkill):**
   Designed for multi-user client-server synchronization over network connections. Over-engineered for two views running in the same single-threaded JavaScript runtime.

---

## Decision

We establish **Native CM6 Transaction Forwarding** coordinated by `editorControllerRegistry` paired with a **Single-Flight Path-Keyed Save Coordinator**:

```
┌────────────────────────────────────────────────────────┐
│               editorControllerRegistry                 │
│  (Registers controllers per paneId; indexed by path)   │
└───────────────▲────────────────────────▲───────────────┘
                │                        │
       Doc Changes (tr.changes)     Remote Dispatch
                │                        │
        ┌───────┴────────┐       ┌───────┴────────┐
        │ Pane 1 (Ctrl)  │       │ Pane 2 (Ctrl)  │
        │ [EditorView A] │       │ [EditorView B] │
        └────────────────┘       └────────────────┘
```

### 1. Direct Transaction Forwarding (`Transaction.remote`)
- `editorControllerRegistry` indexes active `EditorController` instances by canonical note `path`.
- When an editor view dispatches document changes (`tr.docChanged`):
  ```ts
  if (!tr.annotation(Transaction.remote)) {
    editorControllerRegistry.broadcastChanges(
      activeTab.path,
      tr.changes,
      /* excludePaneId */ paneId,
    );
  }
  ```
- Sibling views sharing the same path receive the diff and dispatch:
  ```ts
  view.dispatch({
    changes: forwardedChanges,
    annotations: [Transaction.remote.of(true)],
  });
  ```
- **Independent Undo Stacks:** CodeMirror 6's built-in `@codemirror/history` plugin **automatically ignores remote transactions** (`Transaction.remote.of(true)`). Pressing Ctrl+Z in Pane 1 only undos Pane 1's local typing and never mutates Pane 2's local history.

### 2. Single-Flight Save Coordinator
- Autosave timers (300ms debounce) are coordinated by canonical file path rather than per-pane controller instances.
- When multiple panes view `notes/idea.md`, only **one** in-flight save is scheduled per path.
- The save coordinator captures the latest `EditorState` from the active/focused view, eliminating duplicate IPC calls and Last-Write-Wins disk clobbers.

### 3. Synchronized Dirty Flags
- When a change occurs, all tabs (source and clones) sharing that path are marked dirty in `TabsState` simultaneously.

---

## Consequences

### Positive
- **Zero Data Loss:** Split panes maintain real-time text synchronization.
- **Native Undo/Redo:** Remote typing does not pollute local undo/redo stacks.
- **Minimal Code:** Reuses existing CM6 primitives without introducing third-party CRDT or collaborative networking dependencies.

### Negative / Tradeoffs
- Rapid concurrent typing in both panes at the exact same sub-millisecond tick maps cursor offsets via CM6's `ChangeDesc.mapPos()`, which can occasionally shift cursors by a character if typing overlaps the same word.
