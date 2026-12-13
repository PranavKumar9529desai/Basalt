/**
 * Cross-feature navigation actions, callable without React.
 *
 * These used to live behind `WorkspaceActionsContext`. They never needed
 * component identity: each one reads the stores it operates on and calls the
 * feature API directly. Being plain functions means a view that only *opens*
 * notes never subscribes to anything, and cannot re-render when unrelated
 * workspace state changes.
 */
import { expectSuccess, queries, trashPaths } from "@workspace/platform";
import { basename, isMarkdownPath, label } from "@workspace/ui";
import {
  dirname,
  folderPathFromUri,
  folderUriFor,
  isFolderUri,
  joinPath,
  segmentsOf,
} from "@workspace/utils";
import type { OpenNoteOptions, RenameResult } from "@workspace/views";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import defining vault modules only; the barrel re-exports dialogs that pull ui-popup into the boot graph
import { refreshVaultTree } from "../../features/vault/lib/refreshTree";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import defining vault store only; the barrel re-exports dialogs that pull ui-popup into the boot graph
import { useVaultExplorerStore } from "../../features/vault/store/explorer";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import defining vault store only; the barrel re-exports dialogs that pull ui-popup into the boot graph
import { useVaultTreeStore } from "../../features/vault/store";
import type { CreateNoteResult } from "../../features/vault/types";
import { useTabsStore, type LeafViewState } from "../../features/tabs";
import { openInSystem, routeEntry } from "./openEntry";
import { editorControllerRegistry, prefetchNote } from "../../features/editor";
import { resolveActiveTab } from "./activeEditor";
import { repointPaths, type PathMove } from "./repointPaths";
import { getAppRuntime } from "./appRuntimeRef";
import { leafPath, openDockView } from "./workspaceLeaves";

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
  const isDirty = isFolder
    ? false
    : editorControllerRegistry.isPathDirty(targetPath);
  const existingTab = Object.values(tabs.tabs).find(
    (t) => t.path === targetPath,
  );
  const knownLeafKind = treeIndex.byPath.get(targetPath)?.leafKind;
  // Only markdown loads via `open_note_bundle` (which returns viewState);
  // canvas, drawing, kanban, and base still need `get_file_view_state`.
  const bundleHandlesViewState = knownLeafKind === "markdown";
  let viewState = existingTab?.viewState;
  if (
    !viewState &&
    !bundleHandlesViewState &&
    !isDirty &&
    !line &&
    !subpath &&
    !targetPath.startsWith("view://") &&
    !isFolder
  ) {
    try {
      const raw = await queries
        .get_file_view_state({ path: targetPath })
        .then(expectSuccess);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (
        parsed &&
        typeof parsed === "object" &&
        "type" in parsed &&
        typeof (parsed as { type: unknown }).type === "string"
      ) {
        viewState = parsed as LeafViewState;
      }
    } catch {
      // Fallback: no view state
    }
  }

  const runtime = getAppRuntime();
  if (runtime) {
    if (mode === "current" && requestId !== latestOpenRequest) return null;
    const workspace = runtime.workspace;
    const state: Record<string, unknown> = {
      path: targetPath,
      title,
      ...(line !== undefined ? { line } : {}),
      ...(subpath !== undefined ? { subpath } : {}),
      ...(viewState !== undefined ? { viewState } : {}),
      focusOnOpen: !isFolder,
      ...(renameOnOpen ? { renameOnOpen } : {}),
    };
    const reuseLeaf = (
      leaf: typeof workspace.activeLeaf,
    ): typeof workspace.activeLeaf => {
      if (!leaf) return null;
      leaf.setViewState({ type: route.type, state });
      leaf.setTitle(title);
      workspace.revealLeaf(leaf);
      return leaf;
    };
    let leaf: NonNullable<typeof workspace.activeLeaf> | null = null;
    if (mode === "split") {
      leaf = workspace.getLeaf({
        viewType: route.type,
        state,
        split: true,
        direction: "horizontal",
      });
    } else if (mode === "tab") {
      leaf = workspace.getLeaf({ viewType: route.type, state, newTab: true });
    } else if (sourceTabId) {
      const source = workspace.getLeafById(sourceTabId);
      leaf =
        source && !source.pinned
          ? reuseLeaf(source)
          : workspace.getLeaf({ viewType: route.type, state, newTab: true });
    } else {
      const candidate = [
        workspace.activeLeaf,
        workspace.mostRecentNavigationLeaf,
      ].find(
        (candidateLeaf) =>
          candidateLeaf &&
          !candidateLeaf.pinned &&
          workspace.isNavigationView(candidateLeaf.viewType),
      );
      leaf = candidate
        ? reuseLeaf(candidate)
        : workspace.getLeaf({ viewType: route.type, state, newTab: true });
    }
    leaf?.setTitle(title);
    return leaf?.id ?? null;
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
  const parent = dirname(relPath);
  if (parent) useVaultTreeStore.getState().openFolder(parent);
  useVaultExplorerStore.getState().selectOne(relPath);
  const runtime = getAppRuntime();
  if (runtime) {
    openDockView(runtime.workspace, "left", "file-explorer");
    return;
  }
  useTabsStore
    .getState()
    .dockOpenView("left", "file-explorer", { expand: true });
}

export type UntitledLeafKind =
  | "note"
  | "canvas"
  | "drawing"
  | "kanban"
  | "calendar";

const UNTITLED_ENDPOINTS: Record<
  UntitledLeafKind,
  | "create_untitled_note"
  | "create_untitled_canvas"
  | "create_untitled_drawing"
  | "create_untitled_kanban"
  | "create_untitled_calendar"
> = {
  note: "create_untitled_note",
  canvas: "create_untitled_canvas",
  drawing: "create_untitled_drawing",
  kanban: "create_untitled_kanban",
  calendar: "create_untitled_calendar",
};

function resolveSelectedParentFolder(): string | undefined {
  const { selectedIds } = useVaultExplorerStore.getState();
  const { treeIndex } = useVaultTreeStore.getState();
  for (const id of selectedIds) {
    const node = treeIndex.byPath.get(id);
    if (!node) continue;
    return node.kind === "folder" ? node.path : dirname(node.path);
  }
  return undefined;
}

export async function createUntitledLeaf(
  kind: UntitledLeafKind,
): Promise<void> {
  const parent = resolveSelectedParentFolder();
  const endpoint = UNTITLED_ENDPOINTS[kind];
  const created = await queries[endpoint]({ parent: parent ?? null }).then(
    expectSuccess,
  );
  if (!created) return;
  if (parent) useVaultTreeStore.getState().openFolder(parent);
  await refreshVaultTree();
  await openNote(created.path, {
    renameOnOpen: true,
    mode: "tab",
  });
}

interface RenameNodeResult {
  path: string;
  name: string;
  updated_files: string[];
  moved?: Array<[string, string]>;
}

async function renameAndRepoint(
  oldPath: string,
  invokeRename: () => Promise<RenameNodeResult>,
): Promise<RenameResult> {
  try {
    let result!: RenameNodeResult;
    await repointPaths(async () => {
      result = await invokeRename();
      const moves: PathMove[] = [{ from: oldPath, to: result.path }];
      if (result.moved) {
        moves.push(...result.moved.map(([from, to]) => ({ from, to })));
      }
      return moves;
    }, refreshVaultTree);
    return { ok: true, path: result.path };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}

export async function renameEntry(
  target: { path: string; name: string; isFolder: boolean },
  newName: string,
): Promise<RenameResult> {
  const isNote = !target.isFolder && isMarkdownPath(target.name);
  const result = await renameAndRepoint(target.path, () =>
    isNote
      ? queries
          .rename_note({ path: target.path, new_name: newName })
          .then(expectSuccess)
      : queries
          .rename_path({ path: target.path, new_name: newName })
          .then(expectSuccess),
  );
  if (result.ok && target.isFolder) {
    useVaultTreeStore.getState().openFolder(result.path);
  }
  return result;
}

export async function renameTabNote(
  tab: { id: string; path: string },
  newName: string,
): Promise<RenameResult> {
  return renameAndRepoint(tab.path, () =>
    queries
      .rename_note({ path: tab.path, new_name: newName })
      .then(expectSuccess),
  );
}

export async function moveEntries(
  sourcePaths: string[],
  destinationPath: string,
): Promise<boolean> {
  const moves: PathMove[] = [];
  const runtime = getAppRuntime();
  const openPaths = runtime
    ? runtime.workspace.getAllLeaves().map((leaf) => leafPath(leaf))
    : Object.values(useTabsStore.getState().tabs).map((tab) => tab.path);
  for (const tabPath of openPaths) {
    if (!tabPath) continue;
    const source = sourcePaths.find((path) => {
      const from = segmentsOf(path);
      const tabSegments = segmentsOf(tabPath);
      return (
        from.length > 0 &&
        from.length <= tabSegments.length &&
        from.every((segment, index) => tabSegments[index] === segment)
      );
    });
    if (!source) continue;
    const suffix =
      segmentsOf(tabPath).slice(segmentsOf(source).length).join("/") ||
      basename(source);
    moves.push({
      from: tabPath,
      to: joinPath(destinationPath, suffix),
    });
  }
  let moved = false;
  await repointPaths(async () => {
    await queries
      .move_paths({
        source_paths: sourcePaths,
        destination_rel_path: destinationPath || null,
      })
      .then(expectSuccess);
    moved = true;
    return moves;
  }, refreshVaultTree);
  return moved;
}

export function requestDeleteActiveOrSelected(): void {
  const { selectedIds } = useVaultExplorerStore.getState();
  const { treeIndex } = useVaultTreeStore.getState();
  const selectedItems: Array<{ path: string; name: string }> = [];
  for (const id of selectedIds) {
    const node = treeIndex.byPath.get(id);
    if (node) selectedItems.push({ path: node.path, name: node.name });
  }
  if (selectedItems.length > 0) {
    const displayName =
      selectedItems.length > 1
        ? `${selectedItems.length} items`
        : selectedItems[0]!.name;
    useVaultExplorerStore.getState().requestDelete(
      selectedItems.map((i) => i.path),
      displayName,
    );
    return;
  }
  const active = resolveActiveTab();
  if (active?.path && !active.path.startsWith("view://")) {
    useVaultExplorerStore
      .getState()
      .requestDelete([active.path], basename(active.path));
  }
}

export async function confirmDeleteEntries(): Promise<boolean> {
  const explorer = useVaultExplorerStore.getState();
  const paths = [...explorer.pendingDeletePaths];
  if (paths.length === 0) return false;
  explorer.setIsDeleting(true);
  try {
    await trashPaths(paths);
    await refreshVaultTree();
    const runtime = getAppRuntime();
    if (runtime) {
      for (const leaf of runtime.workspace.getAllLeaves()) {
        const rawPath = leafPath(leaf);
        const leafFilePath = isFolderUri(rawPath)
          ? folderPathFromUri(rawPath)
          : rawPath;
        if (
          leafFilePath &&
          paths.some(
            (p) => leafFilePath === p || leafFilePath.startsWith(`${p}/`),
          )
        ) {
          runtime.workspace.closeLeaf(leaf);
        }
      }
    }
    const state = useTabsStore.getState();
    for (const tab of Object.values(state.tabs)) {
      const tabPath = isFolderUri(tab.path)
        ? folderPathFromUri(tab.path)
        : tab.path;
      if (paths.some((p) => tabPath === p || tabPath.startsWith(`${p}/`))) {
        state.closeTab(tab.id, { force: true });
      }
    }
    return true;
  } catch (err) {
    console.error("[workspaceActions] delete failed:", err);
    return false;
  } finally {
    useVaultExplorerStore.getState().clearDeleteConfirm();
  }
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
