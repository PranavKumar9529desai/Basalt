/**
 * Cross-feature navigation actions, callable without React.
 *
 * These used to live behind `WorkspaceActionsContext`. They never needed
 * component identity: each one reads the stores it operates on and calls the
 * feature API directly. Being plain functions means a view that only *opens*
 * notes never subscribes to anything, and cannot re-render when unrelated
 * workspace state changes.
 */
import { expectSuccess, queries } from "@workspace/platform";
import { isMarkdownPath, label } from "@workspace/ui";
import { dirname, folderPathFromUri, folderUriFor, isFolderUri } from "@workspace/utils";
import type { OpenNoteOptions } from "@workspace/views";
import { refreshVaultTree, useVaultTreeStore } from "../../features/vault";
import type { CreateNoteResult } from "../../features/vault";
import { useTabsStore, type LeafViewState } from "../../features/tabs";
import { openInSystem, routeEntry } from "./openEntry";
import { editorControllerRegistry, prefetchNote } from "../../features/editor";
import { getVaultWorkspace } from "../../features/vault";

/**
 * Monotonic intent counter: only the newest in-place open may repoint a tab
 * after its async route/memento lookups. Explicit tab/split opens still
 * complete because they create their own leaf.
 */
let latestOpenRequest = 0;

/**
 * Open a note by path — the single entry point for wikilinks, backlinks,
 * search, tree clicks, and any view that needs "open this note".
 *
 * Dispatch: facts → registry route → registered view in a tab, or the OS
 * default app. Nothing defaults to markdown. `mode` is Obsidian's leaf
 * resolution: replace the active unpinned tab (default), open a new tab, or
 * split right. Resolves to the tab id, or null when the OS handled the file.
 */
export async function openNote(
  path: string,
  lineOrOptions?: number | OpenNoteOptions,
): Promise<string | null> {
  const requestId = ++latestOpenRequest;
  const opts: OpenNoteOptions =
    typeof lineOrOptions === "number"
      ? { line: lineOrOptions }
      : (lineOrOptions ?? {});
  const { line, subpath, mode = "current", renameOnOpen, sourceTabId } = opts;
  const { treeIndex } = useVaultTreeStore.getState();
  const targetPath = isFolderUri(path)
    ? folderUriFor(folderPathFromUri(path))
    : treeIndex.byPath.get(path)?.kind === "folder"
      ? folderUriFor(path)
      : path;
  const isFolder = isFolderUri(targetPath);
  if (!isFolder && !targetPath.startsWith("view://")) {
    void prefetchNote(targetPath).catch(() => {});
  }
  const route = await routeEntry(targetPath, treeIndex.byPath);
  if (route.kind === "system") {
    await openInSystem(targetPath);
    return null;
  }

  const tabs = useTabsStore.getState();
  const title = label(targetPath);
  // The tab flag is a projection of the editor's dirty cache, which this
  // layer owns; the tabs feature cannot read editor state.
  const isDirty = isFolder ? false : editorControllerRegistry.isPathDirty(targetPath);
  const existingTab = Object.values(tabs.tabs).find((t) => t.path === targetPath);
  let viewState = existingTab?.viewState;
  if (
    !viewState &&
    !isDirty &&
    !line &&
    !subpath &&
    !targetPath.startsWith("view://") &&
    !isFolder
  ) {
    try {
      const memento = await queries
        .get_file_memento({ path: targetPath })
        .then(expectSuccess);
      if (
        memento &&
        typeof memento === "object" &&
        "type" in memento &&
        typeof memento.type === "string"
      ) {
        viewState = memento as LeafViewState;
      }
    } catch {
      // Fallback: no memento
    }
  }

  const input = {
    path: targetPath,
    title,
    line,
    subpath,
    focusOnOpen: !isFolder,
    viewType: route.type,
    viewState,
    isDirty,
    renameOnOpen,
  };
  const tabId =
    mode === "current" && requestId !== latestOpenRequest
      ? null
      : mode === "tab"
        ? tabs.openTab(input)
        : mode === "split"
          ? tabs.openInNewPane(input)
          : sourceTabId
            ? tabs.navigateTab(sourceTabId, input)
            : tabs.navigateActiveTab(input);
  if (tabId) tabs.setTabTitle(tabId, title);
  return tabId;
}
/** Resolve a wikilink target (note or folder) against the current tree in O(1). */
export function findLinkTarget(name: string, sourcePath?: string) {
  return useVaultTreeStore
    .getState()
    .treeIndex.findLinkTarget(name, sourcePath);
}

/** Reveal a path in the file explorer: select it and expand the left dock. */
export function revealFolder(relPath: string): void {
  // Expansion lives in the store so revealing works before the shell publishes
  // its controller; selectNode repeats it for the mounted case.
  const parent = dirname(relPath);
  if (parent) useVaultTreeStore.getState().openFolder(parent);
  getVaultWorkspace()?.controller.selectNode(relPath);
  useTabsStore
    .getState()
    .dockOpenView("left", "file-explorer", { expand: true });
}

/** Re-fetch the vault tree from Rust (coalesced across callers). */
export async function refreshTree(): Promise<void> {
  await refreshVaultTree();
}

/**
 * Quick-switcher "Create new note: <query>" (Obsidian parity): create the
 * named note at the vault root, refresh the tree, and open it.
 */
export async function createNoteFromQuery(name: string): Promise<boolean> {
  const query = name.trim();
  if (!query) return false;
  const fileName = isMarkdownPath(query) ? query : `${query}.md`;
  let result: CreateNoteResult | null = null;
  try {
    result = await queries
      .create_note({
        name: fileName,
        parent: null,
      })
      .then(expectSuccess);
  } catch (err) {
    console.error("[workspaceActions] create_note failed:", err);
    return false;
  }
  if (!result) return false;
  await refreshVaultTree();
  void openNote(result.path);
  return true;
}
