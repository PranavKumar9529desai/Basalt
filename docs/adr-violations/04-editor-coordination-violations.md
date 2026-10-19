# Editor & Document Coordination ADR Violations

## 1. ADR-073: Active Document Mutation Coordinator

**Invariant:**
- Out-of-band document mutations (task toggles from task widgets, tag updates, frontmatter modifications) targeting notes that are currently open in an active CM6 editor pane MUST be routed through the live CM6 editor transaction pipeline (`editorControllerRegistry` / `ActiveDocumentCoordinator`).
- Directly writing to disk when a note is active in an editor pane overwrites unsaved editor changes, causes cursor jumps, and triggers file-watcher reload storms.

### Confirmed Violations

1. **`apps/tauri/src/features/tasks/lib/rowActions.ts:31-48` (`toggleTaskRow`)**
   - **Code:**
     ```typescript
     export async function toggleTaskRow(path: string, line: number, ...) {
       return await invoke<string>("toggle_task", { path, lineNumber: line, ... });
     }
     ```
   - **Issue:** Unconditionally delegates task toggle mutations to the Rust backend (`toggle_task`), completely bypassing `ActiveDocumentCoordinator` even when the target note is open in the active editor pane.

2. **`apps/tauri/src-tauri/src/commands/tasks/mod.rs:414`**
   - **Code:** `std::fs::write(abs, content)`
   - **Issue:** `toggle_task` modifies the document directly on disk without checking whether an active editor pane holds a dirty or live CM6 document instance.

3. **`apps/tauri/src-tauri/src/commands/notes/tags.rs:126`**
   - **Code:** Direct disk write on tag rename / tag removal without checking for active document lease.

4. **`apps/tauri/src-tauri/src/commands/notes/rename.rs` & `rename_attachments.rs`**
   - **Issue:** Wikilink renaming performs out-of-band disk rewrites without notifying or dispatching CM6 transactions to open tab editors holding the modified documents.
