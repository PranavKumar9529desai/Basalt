export interface FileNode {
  id?: string; // The unique identifier for the node (often the path)
  path?: string; // Canonical vault-relative path; reconciles with FlatTreeNode
  name: string; // The display name
  isFolder?: boolean; // Whether the node is a folder/directory
  kind?: "file" | "folder"; // Reconciles with FlatTreeNode.kind
  isOpen?: boolean; // Whether the node is currently open/expanded
  depth: number; // The indentation depth level (0 is root level)
  childCount?: number; // How many children this folder has, to show the child count badge
  isEditing?: boolean; // When true, render an inline input instead of the label
  isCut?: boolean; // When true, render as a cut candidate (reduced emphasis)
  isGhost?: boolean;
  /** Leaf surface classification (`"markdown" | "drawing" | "canvas" | "kanban" | "calendar"` or custom, ADR-044). */
  leafKind?: string | null;
  mtime?: number;
  ctime?: number;
}
