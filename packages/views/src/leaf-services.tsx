import { createContext, useContext, type ReactNode } from "react";
import type { TaskRowActionFn } from "@workspace/editor";
import type { PastedImageData, RenameResult } from "./leaf-types";

/**
 * Services a leaf may need from the workbench. Provided by the shell
 * (WorkspaceShell) around the leaf content — the same role Obsidian's
 * `app` object plays for its views. Features stay decoupled: the markdown
 * leaf never imports the tabs feature, it calls `services.openNote`.
 */
export interface LeafLinkTarget {
  type: "note" | "folder";
  path: string;
  name: string;
  relPath: string;
}

export interface LeafServices {
  /** Open a note by path (preview tab) — wikilinks, backlinks, search. */
  openNote: (path: string) => void;
  /** Flip a tab's dirty flag in the tabs store. */
  markTabDirty: (tabId: string, dirty: boolean) => void;
  /** Resolve a note name (e.g. wikilink target) to a tree node. */
  findNote: (name: string) => { name: string; path: string } | undefined;
  /** Resolve a link target (note or folder) by name. Folders take precedence. */
  findLinkTarget: (name: string) => LeafLinkTarget | undefined;
  /** Reveal a folder in the File Explorer (open folder, select node, activate left dock). */
  revealFolder: (relPath: string) => void;
  /** Snapshot of every open tab id, across all panes. Leaves key per-tab
   * caches by tab id and prune on tab close via onTabStructureChanged. */
  getOpenTabIds: () => Set<string>;
  /** Snapshot of every open tab's note path. Pruning must match on path
   * too: a tab whose id changed (rename/move rekey) is NOT closed. */
  getOpenTabPaths: () => Set<string>;
  /** Live {path, title} for an open tab id, read from the tabs store.
   * Leaves refresh their per-tab metadata caches from this when moves
   * repoint a tab's path without changing its id. Returns null if the
   * tab is closed. */
  getTabInfo: (tabId: string) => { path: string; title: string } | null;
  /** Fires after structural tab mutations (open/close/pin/rename). Returns
   * an unsubscribe function. Ephemeral changes (dirty/active) don't fire. */
  onTabStructureChanged: (cb: () => void) => () => void;
  /** Active note {path,name} (or null) — graph's local-graph root. */
  activeNote: { path: string; name: string } | null;
  /** Open a note as a pinned (non-preview) tab — graph node "open in new tab". */
  openPinned: (
    note: { path: string; title?: string; leafType?: string },
    options?: { activate?: boolean },
  ) => string;
  /** Rename the open note behind a tab (inline-title commit). Repoints the
   * tab's path/title, refreshes the tree, and rewrites wikilinks backend-side. */
  renameNote: (
    tab: { id: string; path: string },
    newName: string,
  ) => Promise<RenameResult>;
  /** Resolve an embed target (`![[target]]`) to a loadable asset URL.
   *  Returns `null` when the target is not a resolvable file. */
  resolveAsset?: (target: string) => string | null;
  /** Render a saved drawing file to an SVG string for `![[drawing]]`
   *  embeds. Returns null when the drawing can't load — callers fall back
   *  to the link chip. Optional — leaves must tolerate its absence. */
  getDrawingSvg?: (path: string) => Promise<string | null>;
  /** Open search with a pre-filled query (tag pills, future operators).
   * Optional — leaves must tolerate absent search. */
  openSearch?: (query: string) => void;
  /** Leaf type for a path (ADR-052): consumes the indexed `leafKind` payload
   * when provided (zero IO), otherwise the extension fast path for
   * non-`.md` files, with backend resolution as the judge for `.md` paths
   * (a drawing renamed to `carfleet.md` routes to the drawing leaf).
   * Always resolves; falls back to `"markdown"`. */
  resolveLeafType: (path: string, leafKind?: string | null) => Promise<string>;
  /** Paste policy read at paste time (Files & links settings): how rich
   * content is inserted and when pasted URLs become links. Provided by the
   * shell so leaves honor user settings without importing the settings
   * feature. Optional — leaves must tolerate its absence. */
  getPastePolicy?: () => {
    defaultPasteMode: "smart" | "keep-formatting" | "plain-text";
    pastedUrlMode: "smart" | "always" | "never";
  };
  /** Toggle a ```` ```tasks ```` row's checkbox at (path, line). */
  onToggleTask?: TaskRowActionFn;
  /** Open the task-edit modal for a ```` ```tasks ```` row at (path, line). */
  onEditTask?: TaskRowActionFn;
  /** Read an image from the OS clipboard (drawing-canvas paste fallback).
   *  Optional — leaves must tolerate its absence. Null when the clipboard
   *  holds nothing image-like. Read at call time so the freshest clipboard
   *  content is returned. */
  readPasteImage?: () => Promise<PastedImageData | null>;
  /** Reconstruct current active plugin CM6 extensions (ADR-056). */
  getPluginExtensions?: () => unknown[];
  /** Subscribe to changes in active plugin CM6 extensions. */
  subscribePluginExtensions?: (callback: () => void) => () => void;
  /** Dispatch an editor/workspace lifecycle event to the plugin event bus. */
  emitLifecycleEvent?: (eventName: string, payload: unknown) => void;
}

const LeafServicesContext = createContext<LeafServices | null>(null);

export function LeafServicesProvider({
  services,
  children,
}: {
  services: LeafServices;
  children: ReactNode;
}) {
  return (
    <LeafServicesContext.Provider value={services}>
      {children}
    </LeafServicesContext.Provider>
  );
}

export function useLeafServices(): LeafServices {
  const services = useContext(LeafServicesContext);
  if (!services) {
    throw new Error("useLeafServices must be used within LeafServicesProvider");
  }
  return services;
}
