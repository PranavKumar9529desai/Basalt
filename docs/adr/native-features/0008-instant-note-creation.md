# Instant note creation

- Status: accepted

All three note-creation entry points (Ctrl+N, sidebar "New note", context-menu "New Note") create the file on disk **instantly, with no name prompt or modal**. Names are auto-generated `Untitled`, `Untitled 1`, … up to `Untitled 99`. The file is created in the same folder as the focused/selected tree node, or the vault root if nothing is selected, and opens in the editor immediately. Deduplication is Rust-side: `create_untitled_note(parent?)` loops until it finds a free slot. The named `create_note` command remains for programmatic use.

The ghost-node inline input is **preserved for folder creation only** (`startFolderInline`) — naming a folder before creation is still the right UX. The rename-after-creation complement is a separate decision: inline title editing (a UI element above CodeMirror, **not** a `# H1` in the markdown) renames the file and rewrites `[[wikilinks]]`, external renames update it through the workspace tree's typed hub events, and new files open with it in edit mode with the whole name selected. Renaming is owned by the inline-title ADR, not by creation.
