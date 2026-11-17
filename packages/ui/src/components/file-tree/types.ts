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

export interface FileTreeProps<T extends FileNode = FileNode> {
  nodes: T[]; // Flat array of VISIBLE nodes
  selectedIds?: Set<string>;
  openFolders?: ReadonlySet<string>;
  cutIds?: ReadonlySet<string>;
  renamingId?: string | null;
  renamingName?: string | null;
  onSelect: (node: T, e: React.UIEvent) => void;
  onToggleExpand: (node: T, e: React.UIEvent) => void;
  /** Middle-click on a file row: open in a new tab. */
  onAuxClick?: (node: T, e: React.MouseEvent) => void;
  onContextMenu?: (node: T, e: React.MouseEvent) => void;
  onBackgroundContextMenu?: (e: React.MouseEvent) => void;
  /** Called when the user confirms an inline edit (Enter or blur with text). */
  onCommitEdit?: (node: T, newName: string) => void;
  /** Called when the user cancels an inline edit (Escape or blur with empty). */
  onCancelEdit?: (node: T) => void;
  /** Called on primary pointerdown over a file row (not folders). The caller
   *  decides whether the press becomes a drag (threshold) or stays a click. */
  onDragStart?: (node: T, e: React.PointerEvent) => void;
  className?: string;
}
