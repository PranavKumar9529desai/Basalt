/**
 * Cross-feature navigation actions, callable without React.
 *
 * These used to live behind `WorkspaceActionsContext`. They never needed
 * component identity: each one reads the stores it operates on and calls the
 * feature API directly. Being plain functions means a view that only *opens*
 * notes never subscribes to anything, and cannot re-render when unrelated
 * workspace state changes.
 */
import { expectSuccess, trashPaths } from "@workspace/platform";
import {
  getBootEndpoints,
  getOrCreateBootTransport,
  getSharedEndpoints,
} from "../session/bootTransport";
import { basename, isMarkdownPath, label } from "@workspace/utils/pure";
import {
  dirname,
  folderPathFromUri,
  folderUriFor,
  isFolderUri,
  joinPath,
  segmentsOf,
  type LeafMode,
} from "@workspace/utils/pure";
import type { OpenNoteOptions, RenameResult } from "@workspace/views/contracts";
import { getSetting } from "../../features/settings";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import defining vault modules only; the barrel re-exports dialogs that pull ui-popup into the boot graph
import { refreshVaultTree } from "../../features/vault/lib/refreshTree";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import defining vault store only; the barrel re-exports dialogs that pull ui-popup into the boot graph
import { useVaultExplorerStore } from "../../features/vault/store/explorer";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import defining vault store only; the barrel re-exports dialogs that pull ui-popup into the boot graph
import { useVaultTreeStore } from "../../features/vault/store";
import type { CreateNoteResult } from "../../features/vault/types";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import defining tree index module only; the barrel re-exports dialogs that pull ui-popup into the boot graph
import { resolveCreationTarget } from "../../features/vault/lib/treeIndex";
import { openInSystem, routeEntry, routeEntrySync } from "./openEntry";
import {
  getEditorControllerRegistry,
  prefetchNote,
} from "../../features/editor";
import { resolveActiveTab } from "./activeEditor";
import { repointPaths, type PathMove } from "./repointPaths";
import { getAppRuntime } from "./appRuntimeRef";
import {
  leafPath,
  openDockView,
  pruneLeafHistories,
} from "./workspaceLeaves";
import type { WorkspaceLeaf } from "../../features/workspace";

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
  const runtimeAtStart = getAppRuntime();
  const startNavigationVersions = new Map<string, number>();
  if (runtimeAtStart) {
    for (const leaf of runtimeAtStart.workspace.getAllLeaves()) {
      startNavigationVersions.set(leaf.id, leaf.navigationVersion);
    }
  }
  const opts: OpenNoteOptions =
    typeof lineOrOptions === "number"
      ? { line: lineOrOptions }
      : (lineOrOptions ?? {});
  const { line, subpath, mode = "current", renameOnOpen, sourceTabId, viewMode } = opts;
  const { treeIndex } = useVaultTreeStore.getState();
  const targetPath = isFolderUri(path)
    ? folderUriFor(folderPathFromUri(path))
    : treeIndex.byPath.get(path)?.kind === "folder"
      ? folderUriFor(path)
      : path;
  const isFolder = isFolderUri(targetPath);
  if (!isFolder && !targetPath.startsWith("view://")) {
    void prefetchNote(targetPath, getOrCreateBootTransport()).catch(() => {});
  }
  const route =
    routeEntrySync(targetPath, treeIndex.byPath) ??
    (await routeEntry(targetPath, treeIndex.byPath));
  if (route.kind === "system") {
    await openInSystem(targetPath);
    return null;
  }

  const title = label(targetPath);
  // The tab flag is a projection of the editor's dirty cache, which this
  // layer owns; the tabs feature cannot read editor state.
  const isDirty = isFolder
    ? false
    : (getEditorControllerRegistry()?.isPathDirty(targetPath) ?? false);
  const runtimeForState = getAppRuntime();
  const existingViewState = runtimeForState?.workspace
    .getAllLeaves()
    .find((leaf) => leafPath(leaf) === targetPath)?.state.viewState;
  const existingTab = existingViewState
    ? { viewState: existingViewState }
    : undefined;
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
      const raw = await getSharedEndpoints().queries
        .get_file_view_state({ path: targetPath })
        .then(expectSuccess);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (
        parsed &&
        typeof parsed === "object" &&
        "type" in parsed &&
        typeof (parsed as { type: unknown }).type === "string"
      ) {
        viewState = parsed as Record<string, unknown>;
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
      ...(viewMode !== undefined ? { viewMode } : {}),
      focusOnOpen: !isFolder,
      ...(renameOnOpen ? { renameOnOpen } : {}),
    };
    const navigatedDuringOpen = (leaf: WorkspaceLeaf): boolean => {
      const started = startNavigationVersions.get(leaf.id);
      return started !== undefined && leaf.navigationVersion !== started;
    };
    let leaf: WorkspaceLeaf | null = null;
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
      if (source && !source.pinned) {
        if (navigatedDuringOpen(source)) return null;
        leaf = source;
      } else {
        leaf = workspace.getLeaf({ viewType: route.type, state, newTab: true });
      }
    } else {
      const candidate = [
        workspace.activeLeaf,
        workspace.mostRecentNavigationLeaf,
      ].find(
        (candidateLeaf) =>
          candidateLeaf &&
          !candidateLeaf.pinned &&
          (candidateLeaf.viewType === "empty" ||
            workspace.isNavigationView(candidateLeaf.viewType)),
      );
      if (candidate) {
        if (navigatedDuringOpen(candidate)) return null;
        leaf = candidate;
      } else {
        leaf = workspace.getLeaf({ viewType: route.type, state, newTab: true });
      }
    }
    if (!leaf) return null;
    leaf.navigate({ viewType: route.type, state });
    if (mode === "current") workspace.revealLeaf(leaf);
    return leaf.id;
  }

  return null;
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
  const created = await getSharedEndpoints().queries[endpoint]({ parent: parent ?? null }).then(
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
      ? getSharedEndpoints().queries
          .rename_note({ path: target.path, new_name: newName })
          .then(expectSuccess)
      : getSharedEndpoints().queries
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
    getSharedEndpoints().queries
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
    : [];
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
    await getSharedEndpoints().queries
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
    await trashPaths(getBootEndpoints(), paths);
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
      pruneLeafHistories(runtime.workspace, paths);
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

/** Create a note from a wiki/quick-switcher query through the canonical
 *  `create_note` mutation, then open it in edit mode. Outgoing Links and
 *  unresolved link/embed clicks share this one creation path; the target is
 *  normalized/scoped by the canonical Rust link rules first. */
export async function createNoteFromQuery(
  name: string,
  options: {
    sourcePath?: string;
    subpath?: string;
    mode?: LeafMode;
    notice?: (message: string) => void;
  } = {},
): Promise<boolean> {
  const resolved = resolveCreationTarget(
    name,
    options.sourcePath,
    getSetting("defaultNoteLocation") === "same-folder",
  );
  if (!resolved) {
    options.notice?.(
      name.trim()
        ? `Cannot create a note at an invalid path: "${name.trim()}"`
        : "Cannot create a note with an empty name",
    );
    return false;
  }
  const { path, parent } = resolved;
  const fileName = isMarkdownPath(path) ? path : `${path}.md`;
  let result!: CreateNoteResult;
  try {
    result = await getSharedEndpoints().queries
      .create_note({ name: fileName, parent })
      .then(expectSuccess);
  } catch (err) {
    console.error("[workspaceActions] create_note failed:", err);
    options.notice?.(`Could not create note "${name.trim()}"`);
    return false;
  }
  // The tree refresh is the existing invalidation that rebuilds unresolved
  // link/embed fallbacks in every open editor.
  await refreshVaultTree();
  await openNote(result.path, {
    mode: options.mode,
    subpath: options.subpath,
    viewMode: "edit",
  });
  return true;
}
