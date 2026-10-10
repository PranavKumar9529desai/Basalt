/**
 * Shared path and filename utilities (Frontend parity with Rust `basalt-types::path_utils`).
 */

/**
 * Returns the final component of a path (filename or leaf directory).
 * Handles both POSIX ("/") and Windows ("\\") path separators.
 *
 * @example
 * basename("docs/notes/meeting.md") // "meeting.md"
 * basename("notes\\ideas.canvas")   // "ideas.canvas"
 * basename("untitled")              // "untitled"
 */
export function basename(path: string): string {
  if (!path) return "";
  const normalized = path.replace(/\\/g, "/");
  const segments = normalized.split("/");
  return segments.pop() || normalized;
}

/**
 * Returns the file stem (filename without its trailing extension).
 *
 * @example
 * stemOf("docs/notes/meeting.md") // "meeting"
 * stemOf("ideas.canvas")          // "ideas"
 * stemOf("archive.tar.gz")        // "archive.tar"
 */
export function stemOf(path: string): string {
  const base = basename(path);
  if (/\.excalidraw\.md$/i.test(base)) {
    return base.slice(0, -".excalidraw.md".length);
  }
  if (/\.drawing\.md$/i.test(base)) {
    return base.slice(0, -".drawing.md".length);
  }
  if (/\.kanban\.md$/i.test(base)) {
    return base.slice(0, -".kanban.md".length);
  }
  if (/\.calendar\.md$/i.test(base)) {
    return base.slice(0, -".calendar.md".length);
  }
  if (/\.excalidraw$/i.test(base)) {
    return base.slice(0, -".excalidraw".length);
  }
  if (/\.kanban$/i.test(base)) {
    return base.slice(0, -".kanban".length);
  }
  const dotIndex = base.lastIndexOf(".");
  if (dotIndex <= 0) return base;
  return base.slice(0, dotIndex);
}

/**
 * Human label for a note path: basename minus a known extension.
 * Single authority for tab titles, graph labels, and switcher results.
 *
 * @example
 * label("docs/notes/meeting.md") // "meeting"
 * label("ideas.canvas")          // "ideas"
 */
export function label(path: string): string {
  return stemOf(path) || path;
}

/**
 * Returns the file extension without the dot, lowercased (`""` when none).
 *
 * @example
 * extensionOf("docs/notes/meeting.md") // "md"
 * extensionOf("archive.tar.gz")        // "gz" (last suffix only)
 * extensionOf("untitled")              // ""
 */
export function extensionOf(path: string): string {
  const base = basename(path);
  const dotIndex = base.lastIndexOf(".");
  if (dotIndex <= 0) return "";
  return base.slice(dotIndex + 1).toLowerCase();
}

/**
 * Returns the path's components with empty segments removed (leading,
 * trailing, and duplicate separators), normalized to forward slashes.
 *
 * @example
 * segmentsOf("/docs//notes/meeting.md/") // ["docs", "notes", "meeting.md"]
 * segmentsOf("untitled")                 // ["untitled"]
 * segmentsOf("")                         // []
 */
export function segmentsOf(path: string): string[] {
  return normalizePath(path)
    .split("/")
    .filter((s) => s.length > 0);
}

/**
 * Checks if a path or filename ends with a Markdown extension (`.md`). Case-insensitive.
 */
export function isMarkdownPath(path: string): boolean {
  if (!path) return false;
  return /\.md$/i.test(path);
}

/**
 * Checks if a path or filename ends with a Canvas extension (`.canvas`). Case-insensitive.
 */
export function isCanvasPath(path: string): boolean {
  if (!path) return false;
  return /\.canvas$/i.test(path);
}

/**
 * Checks if a path or filename is a Drawing document (`.excalidraw.md`,
 * `.drawing.md`, or `.excalidraw`). Case-insensitive.
 */
export function isDrawingPath(path: string): boolean {
  if (!path) return false;
  return (
    /\.excalidraw\.md$/i.test(path) ||
    /\.drawing\.md$/i.test(path) ||
    /\.excalidraw$/i.test(path)
  );
}

/**
 * Checks if a path or filename is a Kanban board (`.kanban.md` or `.kanban`). Case-insensitive.
 */
export function isKanbanPath(path: string): boolean {
  if (!path) return false;
  return /\.kanban\.md$/i.test(path) || /\.kanban$/i.test(path);
}

/**
 * Checks if a path or filename is a Calendar document (`.calendar.md`). Case-insensitive.
 */
export function isCalendarPath(path: string): boolean {
  if (!path) return false;
  return /\.calendar\.md$/i.test(path);
}

/**
 * Normalizes a path to forward slashes and strips leading/trailing slashes.
 */
export function normalizePath(path: string): string {
  if (!path) return "";
  return path
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "");
}

/**
 * Returns the path minus its trailing extension, directory segments kept
 * (`"notes/My note.md"` → `"notes/My note"`). Unlike `stemOf` (basename
 * only) this keeps folders — wikilinks reference the full note path.
 */
export function pathWithoutExt(path: string): string {
  const normalized = normalizePath(path);
  const dotIndex = normalized.lastIndexOf(".");
  if (dotIndex <= 0) return normalized;
  return normalized.slice(0, dotIndex);
}

/**
 * Strips the vault path prefix from an absolute path, returning the relative path.
 * Normalizes backslashes and forward slashes so Windows and Unix paths match consistently.
 */
export function getVaultRelativePath(
  vaultPath: string | null | undefined,
  fullPath: string,
): string {
  if (!vaultPath || !fullPath) return fullPath;
  const normVault = vaultPath.replace(/\\/g, "/").replace(/\/+$/, "");
  const normPath = fullPath.replace(/\\/g, "/");
  if (normPath.startsWith(`${normVault}/`)) {
    return normPath.slice(normVault.length + 1);
  }
  return fullPath;
}
