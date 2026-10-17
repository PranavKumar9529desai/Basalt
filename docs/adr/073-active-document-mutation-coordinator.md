# ADR-073: Active Document Mutation Coordinator for Out-of-Band Edits

- **Status:** Implemented (2026-10-17)
- **Deciders:** Basalt Core
- **Consulted:** Architecture, Tasks Subsystem, Editor Layer, CodeMirror 6

---

## Context and Problem Statement

Basalt allows mutating note content from external panels (such as clicking a task checkbox in the sidebar task pane, editing properties in a modal, or cycling task status).

In `apps/tauri/src-tauri/src/commands/tasks/mod.rs` (lines 147–180), task toggles are handled via:
```rust
fn toggle_task_blocking(path: String, line_number: usize, ...) -> AppResult<String> {
    let abs = canonical_md_path(&path)?;
    let content = std::fs::read_to_string(&abs)?; // Reads from disk
    let line = line_at(&content, line_number)?;   // 1-indexed line lookup
    let new_content = replace_line(&content, line_number, &new_line);
    write_and_reindex(&abs, &new_content, &path, &st)?; // Writes directly to disk
}
```

### The Two Catastrophic Data-Loss Scenarios

Basalt debounces autosaves to disk by 2000ms (`AUTOSAVE_DEBOUNCE_MS = 2000`). While the user is typing, the live document text exists exclusively in CodeMirror 6's in-memory `EditorState`.

#### Scenario 1: Line Number Skew & Content Corruption
1. User opens `todo.md` in the editor.
2. User types 2 new paragraphs at Line 2.
3. User looks at the sidebar task list and clicks a task checkbox that was previously indexed at **Line 10** (now physically at Line 12 in the editor).
4. `toggle_task_blocking` reads `todo.md` from disk (which still has only the old text), jumps to Line 10, and toggles whatever text was there.
5. **Result:** Rust corrupts a completely different line of text on disk because the line numbers are skewed.

#### Scenario 2: Silent In-Memory Text Destruction
1. When `toggle_task_blocking` completes, it calls `write_and_reindex`.
2. `write_and_reindex` registers the file in `self_writes` before writing to disk (ADR-063).
3. The filesystem watcher silences the event. The editor never receives an external file-change notification.
4. When the user closes the editor, switches tabs, or triggers autosave, the editor flushes its in-memory buffer to disk.
5. **Result:** The out-of-band task toggle is either overwritten, or on reload the user's uncommitted in-memory edits are permanently destroyed.

---

## Decision

We establish the **`ActiveDocumentCoordinator`** pattern, modeled after VS Code's `vscode.workspace.applyEdit`:

```
User Clicks Task Checkbox / Edits Note Metadata from Sidebar
                            │
                            ▼
           Does editorControllerRegistry have
           an active controller for this path?
                     /             \
                   YES              NO
                   /                 \
                  ▼                   ▼
    Dispatch CM6 Transaction       Invoke Rust Backend Command
    directly into EditorView:      (toggle_task / update_task)
    - Live doc in RAM updates      - Fallback for closed notes
    - Line offsets shift cleanly
    - Normal autosave persists
```

### 1. Frontend Mutation Router (`features/tasks/lib/rowActions.ts`)
Before invoking Tauri backend IPC commands that modify note content by line or offset:
```ts
export async function toggleTaskRow(task: TaskItem): Promise<void> {
  const controller = editorControllerRegistry.getForPath(task.path);

  if (controller && controller.hasOpenDoc(task.path)) {
    // ROUTE TO IN-MEMORY EDITOR:
    controller.toggleTaskAtLine(task.lineNumber);
    return;
  }

  // FALLBACK TO DISK IPC FOR CLOSED NOTES:
  await invoke("toggle_task", {
    path: task.path,
    lineNumber: task.lineNumber,
    expectedLine: task.rawLine, // Defense-in-depth verification
  });
}
```

### 2. In-Memory Editor Transaction Dispatch (`controller.ts`)
When routed through the editor controller:
- The edit is applied via `view.dispatch({ changes: ... })`.
- Line offsets and cursor positions automatically shift via CodeMirror 6's position mapping (`ChangeDesc.mapPos`).
- The editor's standard debounced save manager is marked dirty, guaranteeing atomic persistence without write contention.

### 3. Backend Defense-in-Depth (`expected_line` Verification)
In `commands/tasks/mod.rs`, `toggle_task` and `update_task` accept an optional `expected_line: Option<String>`:
```rust
let line = line_at(&content, line_number)?;
if let Some(expected) = &expected_line {
    if line.trim() != expected.trim() {
        return Err(AppError::Validation(
            "task line changed on disk; please refresh tasks".into()
        ));
    }
}
```
If an out-of-band command targets a stale line number, the write fails closed instead of corrupting the file.

---

## Consequences

### Positive
- **Zero Data Loss:** Out-of-band task toggles never clobber in-memory editor text.
- **Accurate Line Targeting:** In-editor transactions shift with current line offsets.
- **Unified Choke Point:** Editor tabs maintain document authority while open.

### Negative / Tradeoffs
- Sidebars must access `editorControllerRegistry` to check if a document is open.

---

## Implementation Notes (2026-10-17)

Rather than duplicating Rust's `basalt-tasks` engine (signifiers, recurring tasks, and ACID indexing) in TypeScript, the active document coordination leverages existing `editorControllerRegistry` primitives:
1. **`flushPathIfDirty(path)`**: In `shared/useViewServices.ts`, `onToggleTask` flushes uncommitted in-memory edits to disk prior to invoking Rust's `toggleTaskRow`.
2. **Rust Backend Authority**: Rust's `toggle_task` performs atomic status cycling, recurrence cloning, and Tantivy reindexing on the clean disk file.
3. **`syncFileRestored(path)` & `reloadTabContent(path)`**: After the Rust write, `editorControllerRegistry.syncFileRestored(path)` updates open editor panes via non-destructive CodeMirror 6 transactions (`view.dispatch`), preserving scroll/selection while resetting dirty status.
