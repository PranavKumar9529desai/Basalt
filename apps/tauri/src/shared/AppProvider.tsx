import { useActiveNoteStore } from "../features/editor";
import { findLeaf, getTabByPath, useTabsStore } from "../features/tabs";
import {
  findLinkTarget,
  findNoteByName,
  useVaultTree,
} from "../features/vault";
import type { FlatTreeNode } from "../features/vault";
import { useWorkspace } from "./useWorkspace";
import { resolveLeafType } from "./resolveLeafType";
import { basename, isMarkdownPath } from "@workspace/ui";
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useMemo,
} from "react";

function useWorkspaceState(vaultPath: string, initialTree: FlatTreeNode[]) {
  const tree = useVaultTree(initialTree);
  const { treeNodes, visibleNodes, toggleFolder, openFolder, refreshTree } =
    tree;

  const activeNote = useActiveNoteStore((s) => s.activeNote);
  const activeNoteBacklinks = useActiveNoteStore((s) => s.activeNoteBacklinks);
  const activeNotePath = activeNote?.path ?? null;
  const openInPreview = useTabsStore((s) => s.openInPreview);
  const openPinned = useTabsStore((s) => s.openPinned);
  const setTabTitle = useTabsStore((s) => s.setTabTitle);
  const closeTab = useTabsStore((s) => s.closeTab);
  const dockOpenView = useTabsStore((s) => s.dockOpenView);

  // Select ONLY the tab for the active note's path (a single TabModel ref),
  // never the whole tabs/root records. zustand re-renders when the returned
  // value changes (Object.is), so picking one tab reference means unrelated
  // tab/pane mutations — markTabDirty / setTabTitle on other tabs, activateTab
  // between notes — don't re-render the whole app shell.
  const activeNoteTab = useTabsStore((s) => {
    if (!activeNotePath) return null;
    const leaf = findLeaf(s.root, s.activePaneId);
    return leaf
      ? getTabByPath(leaf.tabGroup.tabIds, s.tabs, activeNotePath)
      : null;
  });

  const workspace = useWorkspace({
    vaultPath,
    treeNodes,
    visibleNodes,
    openFolder,
    toggleFolder,
    refreshTree,
    editor: {
      activeNote,
      activeNoteTab,
      openInPreview,
      openPinned,
      setTabTitle,
      closeTab,
    },
  });

  const selectNode = workspace.controller.selectNode;

  const findNote = useCallback(
    (name: string) => findNoteByName(treeNodes, name),
    [treeNodes],
  );

  // Find a link target (note or folder) by name — folders take precedence.
  const findLinkTargetFn = useCallback(
    (name: string) => findLinkTarget(treeNodes, name),
    [treeNodes],
  );

  const revealFolder = useCallback(
    (relPath: string) => {
      selectNode(relPath);
      dockOpenView("left", "file-explorer", { expand: true });
    },
    [dockOpenView, selectNode],
  );

  // Open a note by path — the single entry point for wikilinks, backlinks,
  // search, and any view that needs "open this note". Title resolves from
  // the tree, falling back to the path's basename. Leaf type is
  // marker-authoritative: a renamed drawing must open as a drawing.
  const openNote = useCallback(
    (path: string, line?: number) => {
      const node = treeNodes.find((n) => n.kind === "file" && n.path === path);
      const name = node?.name ?? basename(path);
      resolveLeafType(path, node?.leafKind).then((leafType) => {
        const tabId = openInPreview({
          path,
          title: name,
          line,
          focusOnOpen: true,
          leafType,
        });
        setTabTitle(tabId, name);
      });
    },
    [treeNodes, openInPreview, setTabTitle],
  );
  const { createNote } = workspace.mutations;
  // Quick-switcher "Create new note: <query>" (Obsidian parity): create the
  // named note at the vault root, refresh the tree, and open it.
  const createNoteFromQuery = useCallback(
    async (name: string): Promise<boolean> => {
      const q = name.trim();
      if (!q) return false;
      const fileName = isMarkdownPath(q) ? q : `${q}.md`;
      const result = await createNote(fileName);
      if (!result) return false;
      await refreshTree();
      openNote(result.path);
      return true;
    },
    [createNote, refreshTree, openNote],
  );

  return {
    vaultPath,
    ...tree,
    ...workspace,
    activeNoteTab,
    activeNote,
    activeNoteBacklinks,
    findNote,
    findLinkTarget: findLinkTargetFn,
    revealFolder,
    openNote,
    createNoteFromQuery,
  };
}

export type AppContextValue = ReturnType<typeof useWorkspaceState>;

const AppContext = createContext<AppContextValue | null>(null);

/**
 * Low-churn workspace seams for views that perform an action but do not need
 * the full reactive workspace snapshot. Keeping these callbacks in a separate
 * context prevents those views from rerendering on active-tab, dirty-state,
 * selection, or editor updates.
 */
interface WorkspaceActions {
  openNote: AppContextValue["openNote"];
  findNote: AppContextValue["findNote"];
  findLinkTarget: AppContextValue["findLinkTarget"];
  revealFolder: AppContextValue["revealFolder"];
  createNoteFromQuery: AppContextValue["createNoteFromQuery"];
}

const WorkspaceActionsContext = createContext<WorkspaceActions | null>(null);

/**
 * App context for workbench views (ADR-018): owns the single instance of the
 * cross-feature composition (vault tree + useWorkspace) and exposes
 * it via context instead of prop drills — the role Obsidian's `app` object
 * plays for its views, and the surface future plugins will receive. Mount
 * exactly once (Shell); the hooks underneath hold state and must
 * never be instantiated twice.
 */
export function AppProvider({
  vaultPath,
  initialTree,
  children,
}: {
  vaultPath: string;
  initialTree: FlatTreeNode[];
  children: ReactNode;
}) {
  const value = useWorkspaceState(vaultPath, initialTree);
  const actions = useMemo<WorkspaceActions>(
    () => ({
      openNote: value.openNote,
      findNote: value.findNote,
      findLinkTarget: value.findLinkTarget,
      revealFolder: value.revealFolder,
      createNoteFromQuery: value.createNoteFromQuery,
    }),
    [
      value.openNote,
      value.findNote,
      value.findLinkTarget,
      value.revealFolder,
      value.createNoteFromQuery,
    ],
  );
  return (
    <AppContext.Provider value={value}>
      <WorkspaceActionsContext.Provider value={actions}>
        {children}
      </WorkspaceActionsContext.Provider>
    </AppContext.Provider>
  );
}

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useAppContext must be used within an AppProvider");
  }
  return ctx;
}

export function useWorkspaceActions(): WorkspaceActions {
  const ctx = useContext(WorkspaceActionsContext);
  if (!ctx) {
    throw new Error("useWorkspaceActions must be used within an AppProvider");
  }
  return ctx;
}
