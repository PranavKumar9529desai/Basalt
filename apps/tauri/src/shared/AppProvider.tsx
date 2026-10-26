import { useActiveNoteStore } from "../features/editor";
import { findLeaf, getTabByPath, useTabsStore, useRecentsStore } from "../features/tabs";
import { findLinkTarget, useVaultTree } from "../features/vault";
import type { FlatTreeNode } from "../features/vault";
import { useSetting } from "../features/settings";
import { useWorkspace } from "./useWorkspace";
import type { UseVaultMutationsReturn } from "../features/vault";
import { openInSystem, routeEntry } from "./openEntry";
import type { OpenNoteOptions } from "@workspace/views";
import { isMarkdownPath, label } from "@workspace/ui";
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
} from "react";
import { startDeletedFilePurgeScheduler } from "./deletedFilePurge";
import { useAppEvent } from "./events";

function useWorkspaceState(
  vaultPath: string,
  initialTree: FlatTreeNode[],
  mutations: UseVaultMutationsReturn,
  initialOpenFolders?: string[],
) {
  const fileSortOrder = useSetting("fileSortOrder");
  const tree = useVaultTree(
    initialTree,
    initialOpenFolders,
    fileSortOrder,
  );
  const { treeNodes, visibleNodes, toggleFolder, openFolder, refreshTree } =
    tree;
  useAppEvent("vault:stage", () => {
    if (initialTree.length > 0 || treeNodes.length > 0) return;
    void refreshTree();
  });

  useAppEvent("vault:files-changed", (batch) => {
    if (batch.needsTreeRefresh) {
      void refreshTree();
    }
  });

  useAppEvent("vault:indexing-complete", () => {
    void refreshTree();
  });

  const activeNote = useActiveNoteStore((s) => s.activeNote);
  const activeNoteBacklinks = useActiveNoteStore((s) => s.activeNoteBacklinks);
  const activeNotePath = activeNote?.path ?? null;
  const openInPreview = useTabsStore((s) => s.openInPreview);
  const openPinned = useTabsStore((s) => s.openPinned);
  const setTabTitle = useTabsStore((s) => s.setTabTitle);
  const closeTab = useTabsStore((s) => s.closeTab);
  const dockOpenView = useTabsStore((s) => s.dockOpenView);
  const splitActivePane = useTabsStore((s) => s.splitActivePane);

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

  // Open a note by path — the single entry point for wikilinks, backlinks,
  // search, tree clicks, and any view that needs "open this note". Dispatch:
  // facts → registry route → registered view in a tab, or the OS default app.
  // Nothing defaults to markdown. Resolves to the tab id, or null for OS opens.
  const treeNodeMap = useMemo(() => {
    const map = new Map<string, FlatTreeNode>();
    for (const node of treeNodes) {
      if (node.kind === "file") map.set(node.path, node);
    }
    return map;
  }, [treeNodes]);

  const openNote = useCallback(
    async (
      path: string,
      lineOrOptions?: number | OpenNoteOptions,
    ): Promise<string | null> => {
      const opts: OpenNoteOptions =
        typeof lineOrOptions === "number" ? { line: lineOrOptions } : (lineOrOptions ?? {});
      const { line, subpath, split = false, mode = "preview" } = opts;
      const route = await routeEntry(path, treeNodeMap);
      if (route.kind === "system") {
        await openInSystem(path);
        return null;
      }
      if (split) splitActivePane("vertical");
      const title = label(path);
      const input = {
        path,
        title,
        line,
        subpath,
        focusOnOpen: true,
        viewType: route.type,
        renameOnOpen:
          typeof lineOrOptions === "object" ? lineOrOptions.renameOnOpen : undefined,
      };
      const tabId =
        mode === "pinned" ? openPinned(input) : openInPreview(input);
      setTabTitle(tabId, title);
      return tabId;
    },
    [splitActivePane, treeNodeMap, openInPreview, openPinned, setTabTitle],
  );

  const workspace = useWorkspace({
    vaultPath,
    treeNodes,
    visibleNodes,
    openFolder,
    toggleFolder,
    refreshTree,
    openNote,
    applyOptimisticAction: tree.applyOptimisticAction,
    mutations,
    editor: {
      activeNote,
      activeNoteTab,
      closeTab,
    },
  });

  const selectNode = workspace.controller.selectNode;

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

  const { createNote } = workspace.mutations;

  const pushRecent = useRecentsStore((s) => s.pushRecent);
  const pruneRecents = useRecentsStore((s) => s.pruneRecents);

  // Recents LRU (T4): the active note is the single "recently opened" signal —
  // it covers opens, tab switches, history navigation, and pane focus.
  useEffect(() => {
    if (activeNotePath) pushRecent(activeNotePath);
  }, [activeNotePath, pushRecent]);

  // Deleted or moved notes drop out of the recents list.
  useEffect(() => {
    pruneRecents(
      treeNodes.filter((n) => n.kind === "file").map((n) => n.path),
    );
  }, [treeNodes, pruneRecents]);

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

  return useMemo(
    () => ({
      vaultPath,
      ...tree,
      ...workspace,
      activeNoteTab,
      activeNote,
      activeNoteBacklinks,
      findLinkTarget: findLinkTargetFn,
      revealFolder,
      openNote,
      createNoteFromQuery,
    }),
    [
      vaultPath,
      tree,
      workspace,
      activeNoteTab,
      activeNote,
      activeNoteBacklinks,
      findLinkTargetFn,
      revealFolder,
      openNote,
      createNoteFromQuery,
    ],
  );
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
  createNoteFromQuery: AppContextValue["createNoteFromQuery"];
  revealFolder: AppContextValue["revealFolder"];
}

const WorkspaceActionsContext = createContext<WorkspaceActions | null>(null);

/**
 * App context for workbench views (ADR-011): owns the single instance of the
 * cross-feature composition (vault tree + useWorkspace) and exposes
 * it via context instead of prop drills — the role Obsidian's `app` object
 * plays for its views, and the surface future plugins will receive. Mount
 * exactly once (Shell); the hooks underneath hold state and must
 * never be instantiated twice.
 */
export function AppProvider({
  vaultPath,
  initialTree,
  initialOpenFolders,
  mutations,
  children,
}: {
  vaultPath: string;
  initialTree: FlatTreeNode[];
  initialOpenFolders?: string[];
  mutations: UseVaultMutationsReturn;
  children: ReactNode;
}) {
  const value = useWorkspaceState(vaultPath, initialTree, mutations, initialOpenFolders);
  const actions = useMemo<WorkspaceActions>(
    () => ({
      openNote: value.openNote,
      createNoteFromQuery: value.createNoteFromQuery,
      revealFolder: value.revealFolder,
    }),
    [value.openNote, value.createNoteFromQuery, value.revealFolder],
  );
  useEffect(() => {
    const cleanup = startDeletedFilePurgeScheduler();
    return cleanup;
  }, []);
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
