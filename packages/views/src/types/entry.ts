export const DOCUMENT_KINDS: readonly DocumentKind[] = ["markdown", "drawing", "canvas", "kanban", "calendar"];

/** Content-derived document surface (closed set; mirrors Rust `DocumentKind`). */
export type DocumentKind = "markdown" | "drawing" | "canvas" | "kanban" | "calendar";

/** Whether the file's bytes are text or binary (mirrors Rust `ContentKind`). */
export type ContentKind = "text" | "binary";

/** What the backend knows about one vault path (mirrors Rust `EntryFacts`). */
export interface EntryFacts {
  document: DocumentKind | null;
  content: ContentKind;
}

/** Extension or basename -> view type, e.g. `{ "*.md": "markdown" }`. Longest pattern wins. */
export type AssociationMap = Record<string, string>;

/** Where one open goes: a registered view, or the OS default app. */
export type Route = { kind: "view"; type: string } | { kind: "system" };
