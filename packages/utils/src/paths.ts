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
 * Returns the parent directory path, or `""` if at the root.
 * Mirror of Rust `VaultPath::parent()`.
 *
 * @example
 * dirname("docs/notes/meeting.md") // "docs/notes"
 * dirname("notes\\ideas.canvas")   // "notes"
 * dirname("meeting.md")            // ""
 * dirname("")                      // ""
 */
export function dirname(path: string): string {
  if (!path) return "";
  const normalized = path.replace(/\\/g, "/");
  const lastSlash = normalized.lastIndexOf("/");
  if (lastSlash <= 0) return "";
  return normalized.slice(0, lastSlash);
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

export const FOLDER_URI_PREFIX = "folder://";

export function isFolderUri(path: string): boolean {
  return path.startsWith(FOLDER_URI_PREFIX);
}

export function folderPathFromUri(path: string): string {
  if (!isFolderUri(path)) return normalizePath(path);
  return normalizePath(path.slice(FOLDER_URI_PREFIX.length));
}

export function folderUriFor(folderPath: string): string {
  return `${FOLDER_URI_PREFIX}${folderPathFromUri(folderPath)}`;
}

/**
 * Human label for a note path: basename minus a known extension.
 * Single authority for tab titles, graph labels, and switcher results.
 *
 * @example
 * label("docs/notes/meeting.md") // "meeting"
 * label("ideas.canvas")          // "ideas"
 * label("folder://docs/v1.0")    // "v1.0"
 */
export function label(path: string): string {
  if (isFolderUri(path)) {
    const inner = folderPathFromUri(path);
    return inner ? basename(inner) : "Vault";
  }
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
 * The extension → leaf-kind contract. THE single source of truth for which
 * file extensions open as which surface.
 *
 * Both consumers below derive from it, so a kind can never drift between
 * them — which is exactly what happened when the `leafRegistry` descriptors
 * in `app-shell/registrations.ts` and the `is<Kind>Path` predicates each
 * carried their own copy of this list (`.drawing.md` and `.kanban.md` were
 * registered in one and not the other, so the two answered differently).
 *
 * Order is longest-first where a kind has compound extensions: consumers that
 * match greedily must prefer `.excalidraw.md` over `.excalidraw`.
 */
export const LEAF_EXTENSIONS = {
  markdown: [".md", ".markdown"],
  canvas: [".canvas"],
  drawing: [".excalidraw.md", ".drawing.md", ".excalidraw"],
  kanban: [".kanban.md", ".kanban"],
  calendar: [".calendar.md"],
  bases: [".base"],
} as const;

/** A leaf kind that owns file extensions (excludes extensionless kinds like graph). */
export type ExtensionLeafKind = keyof typeof LEAF_EXTENSIONS;

/** True when the path ends with one of the kind's extensions. Case-insensitive. */
function hasLeafExtension(path: string, kind: ExtensionLeafKind): boolean {
  if (!path) return false;
  const lower = path.toLowerCase();
  return LEAF_EXTENSIONS[kind].some((ext) => lower.endsWith(ext.toLowerCase()));
}

/**
 * Obsidian graph label: the basename with a final `.md` removed. Unlike
 * `stemOf`, only `.md` is stripped — canvas, drawing and attachment files keep
 * their extension, and `.markdown` is not an Obsidian note extension.
 *
 * @example
 * basenameWithoutMd("DSA/Binary Search.md") // "Binary Search"
 * basenameWithoutMd("board.canvas")         // "board.canvas"
 */
export function basenameWithoutMd(path: string): string {
  const base = basename(path);
  return base.length > 3 && /\.md$/i.test(base) ? base.slice(0, -3) : base;
}

/** True when the path ends with a Markdown extension (`.md`, `.markdown`). */
export function isMarkdownPath(path: string): boolean {
  return hasLeafExtension(path, "markdown");
}

/** True when the path ends with a Canvas extension (`.canvas`). */
export function isCanvasPath(path: string): boolean {
  return hasLeafExtension(path, "canvas");
}

/** True when the path is a Drawing document (`.excalidraw.md`, `.drawing.md`, `.excalidraw`). */
export function isDrawingPath(path: string): boolean {
  return hasLeafExtension(path, "drawing");
}

/** True when the path is a Kanban board (`.kanban.md`, `.kanban`). */
export function isKanbanPath(path: string): boolean {
  return hasLeafExtension(path, "kanban");
}

/** True when the path is a Calendar document (`.calendar.md`). */
export function isCalendarPath(path: string): boolean {
  return hasLeafExtension(path, "calendar");
}

/**
 * True when the path is an Obsidian Bases file (`.base`).
 *
 * A base has a workbench surface but stays a vault asset — it is deliberately
 * absent from `isNotePath`, so it stays out of the graph and the search index.
 */
export function isBasePath(path: string): boolean {
  return hasLeafExtension(path, "bases");
}

/** True when the path can be a document surface (mirror of Rust `is_note_path`). */
export function isNotePath(path: string): boolean {
  return isMarkdownPath(path) || isCanvasPath(path) || isDrawingPath(path)
    || isKanbanPath(path) || isCalendarPath(path);
}

const BASALT_NOTE_URI_PREFIX = "basalt://note/";

/** Canonical Basalt URI for a vault-relative note path, with encoded segments. */
export function basaltNoteUri(path: string): string {
  return `${BASALT_NOTE_URI_PREFIX}${segmentsOf(path)
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}

/** Vault-relative path from a Basalt note URI, or `null` for other links. */
export function notePathFromUri(uri: string): string | null {
  if (!uri.startsWith(BASALT_NOTE_URI_PREFIX)) return null;
  try {
    const decoded = uri
      .slice(BASALT_NOTE_URI_PREFIX.length)
      .split("/")
      .map((segment) => decodeURIComponent(segment))
      .join("/");
    return segmentsOf(decoded).join("/");
  } catch {
    return null;
  }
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

/** Join a vault-relative child onto a parent directory (root kept absolute). */
export function joinPath(parent: string, child: string): string {
  const tail = normalizePath(child);
  const normalized = parent.replace(/\\/g, "/");
  const head = normalized.replace(/\/+$/, "");
  if (!head) return normalized.startsWith("/") && tail ? `/${tail}` : tail;
  return tail ? `${head}/${tail}` : head;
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

/** Migrate persisted legacy paths into the active vault's canonical identity. */
export function migrateLegacyVaultPath(
  vaultPath: string,
  path: string,
): string | null {
  if (path.startsWith("view://") || isFolderUri(path)) return path;

  const root = vaultPath.replace(/\\/g, "/").replace(/\/+$/, "") || "/";
  const candidate = path.replace(/\\/g, "/");
  const isAbsolute = candidate.startsWith("/") || /^[a-z]:\//i.test(candidate);

  if (!isAbsolute) {
    return candidate.split("/").some((part) => part === "." || part === "..")
      ? null
      : candidate;
  }

  const isWindows = /^[a-z]:\//i.test(root) || root.startsWith("//");
  const comparableRoot = isWindows ? root.toLowerCase() : root;
  const comparablePath = isWindows ? candidate.toLowerCase() : candidate;
  const prefix = `${comparableRoot.replace(/\/+$/, "")}/`;
  if (comparablePath === comparableRoot) return "";
  if (!comparablePath.startsWith(prefix)) return null;

  const relative = candidate.slice(prefix.length);
  return relative.split("/").some((part) => part === "." || part === "..")
    ? null
    : relative;
}
