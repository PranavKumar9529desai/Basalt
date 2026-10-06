# Shared Frontend Utilities (`@workspace/ui`)

> Extracted from CONVENTIONS.md §13 (2026-09-14).

Pure, framework-agnostic helper functions that are required across multiple features or packages belong in `@workspace/ui` (`packages/ui/src/lib/`).

### 13.1 Canonical Path Utilities (`packages/ui/src/lib/paths.ts`)

Never re-implement string manipulation for note paths, extensions, or filenames across features. Always import the canonical helpers:

```ts
import {
  basename, // "folder/note.md" → "note.md"
  stemOf, // "folder/note.canvas" → "note"
  extensionOf, // "folder/note.md" → "md"
  segmentsOf, // "folder/note.md" → ["folder", "note.md"]
  isMarkdownPath, // true for .md / .markdown
  isCanvasPath, // true for .canvas
  isDrawingPath, // true for .drawing.md / .excalidraw.md / .drawing / .excalidraw
  isKanbanPath, // true for .kanban.md / .kanban
  isCalendarPath, // true for .calendar.md / .calendar
  normalizePath, // normalizes backslashes to forward slashes and trims leading/trailing slashes
  pathWithoutExt, // "folder/note.md" → "folder/note"
} from "@workspace/ui";
```

### 13.2 Path Operation Anti-Patterns

```ts
// ❌ WRONG — ad-hoc basename extraction
const name = path.split("/").pop() ?? path;
const name = path.slice(path.lastIndexOf("/") + 1);

// ✅ CORRECT
const name = basename(path);

// ❌ WRONG — ad-hoc extension removal / stem extraction
const title = path.replace(/\.md$/, "");
const title = basename(path).replace(/\.(md|canvas)$/, "");

// ✅ CORRECT
const title = stemOf(path);

// ❌ WRONG — ad-hoc extension checks
if (path.endsWith(".md") || path.endsWith(".markdown")) { ... }
if (path.endsWith(".canvas")) { ... }

// ✅ CORRECT
if (isMarkdownPath(path)) { ... }
if (isCanvasPath(path)) { ... }
if (isDrawingPath(path)) { ... }
```
