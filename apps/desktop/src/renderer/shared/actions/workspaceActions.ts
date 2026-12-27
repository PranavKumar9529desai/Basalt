import { getLiveEndpoints } from "../session/liveEndpoints";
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
  getOrCreateBootTransport,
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
import type { OpenNoteOptions, RenameResult } from "@workspace/app-api";
import type { CreateNoteResult } from "../../features/vault";
import { getHostPresentation } from "../app/hostPresentation";
import {
  getOptionalVaultPresentation,
  getVaultPresentation,
} from "../app/vaultPresentation";
import { openInSystem, routeEntry, routeEntrySync } from "./openEntry";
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
  const presentationAtStart = getOptionalVaultPresentation();
  const requestId = presentationAtStart?.nextOpenRequestId() ?? 0;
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
  const { treeIndex } = (presentationAtStart ?? getVaultPresentation()).vaultTree.store.getState();
  const targetPath = isFolderUri(path)
    ? folderUriFor(folderPathFromUri(path))
    : treeIndex.byPath.get(path)?.kind === "folder"
      ? folderUriFor(path)
      : path;
  const isFolder = isFolderUri(targetPath);
  if (!isFolder && !targetPath.startsWith("view://")) {
    const cache = getOptionalVaultPresentation()?.noteIoCache;
    if (cache) {
      void cache
        .prefetchNote(targetPath, getOrCreateBootTransport())
        .catch(() => {});
    }
  }
  const route =
    routeEntrySync(targetPath, treeIndex.byPath) ??
    (await routeEntry(targetPath, treeIndex.byPath));
  if (getAppRuntime() !== runtimeAtStart || getOptionalVaultPresentation() !== presentationAtStart) return null;
  if (route.kind === "system") {
    await openInSystem(targetPath);
    return null;
  }

  const title = label(targetPath);
  // The tab flag is a projection of the editor's dirty cache, which this
  // layer owns; the tabs feature cannot read editor state.
  const isDirty = isFolder
    ? false
    : (getAppRuntime()?.app.documentAuthority?.isDirty?.(targetPath) ?? false);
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
      const raw = await getLiveEndpoints().queries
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
  if (runtime !== runtimeAtStart || getOptionalVaultPresentation() !== presentationAtStart) return null;
  if (runtime) {
    if (
      mode === "current" &&
      presentationAtStart &&
      !presentationAtStart.isLatestOpenRequest(requestId)
    ) {
      return null;
    }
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
  return getVaultPresentation()
    .vaultTree.store.getState()
    .treeIndex.findLinkTarget(name, sourcePath);
}

/** Reveal a path in the file explorer: select it and expand the left dock. */
export function revealFolder(relPath: string): void {
  const parent = dirname(relPath);
  const presentation = getVaultPresentation();
  if (parent) presentation.vaultTree.store.getState().openFolder(parent);
  presentation.vaultExplorer.getState().selectOne(relPath);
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
> = Object.freeze({
  note: "create_untitled_note",
  canvas: "create_untitled_canvas",
  drawing: "create_untitled_drawing",
  kanban: "create_untitled_kanban",
  calendar: "create_untitled_calendar",
});

function resolveSelectedParentFolder(): string | undefined {
  const presentation = getVaultPresentation();
  const { selectedIds } = presentation.vaultExplorer.getState();
  const { treeIndex } = presentation.vaultTree.store.getState();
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
  const created = await getLiveEndpoints().queries[endpoint]({ parent: parent ?? null }).then(
    expectSuccess,
  );
  if (!created) return;
  if (parent) getVaultPresentation().vaultTree.store.getState().openFolder(parent);
  await getVaultPresentation().vaultTree.refresh.refresh();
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
    }, refreshTree);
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
      ? getLiveEndpoints().queries
          .rename_note({ path: target.path, new_name: newName })
          .then(expectSuccess)
      : getLiveEndpoints().queries
          .rename_path({ path: target.path, new_name: newName })
          .then(expectSuccess),
  );
  if (result.ok && target.isFolder) {
    getVaultPresentation().vaultTree.store.getState().openFolder(result.path);
  }
  return result;
}

export async function renameTabNote(
  tab: { id: string; path: string },
  newName: string,
): Promise<RenameResult> {
  return renameAndRepoint(tab.path, () =>
    getLiveEndpoints().queries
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
    await getLiveEndpoints().queries
      .move_paths({
        source_paths: sourcePaths,
        destination_rel_path: destinationPath || null,
      })
      .then(expectSuccess);
    moved = true;
    return moves;
  }, refreshTree);
  return moved;
}

export function requestDeleteActiveOrSelected(): void {
  const presentation = getVaultPresentation();
  const { selectedIds } = presentation.vaultExplorer.getState();
  const { treeIndex } = presentation.vaultTree.store.getState();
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
    presentation.vaultExplorer.getState().requestDelete(
      selectedItems.map((i) => i.path),
      displayName,
    );
    return;
  }
  const active = resolveActiveTab();
  if (active?.path && !active.path.startsWith("view://")) {
    presentation.vaultExplorer
      .getState()
      .requestDelete([active.path], basename(active.path));
  }
}

export async function confirmDeleteEntries(): Promise<boolean> {
  const presentation = getVaultPresentation();
  const explorer = presentation.vaultExplorer.getState();
  if (explorer.pendingDeletePaths.length === 0) return false;
  const paths = explorer.deleteOrphanAssets ? [...new Set([...explorer.pendingDeletePaths, ...explorer.pendingOrphanAssets.map((a) => a.path)])] : [...explorer.pendingDeletePaths];
  explorer.setIsDeleting(true);
  try {
    await trashPaths(getLiveEndpoints(), paths);
    await presentation.vaultTree.refresh.refresh();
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
    presentation.vaultExplorer.getState().clearDeleteConfirm();
  }
}

/** Re-fetch the vault tree from Rust (coalesced across callers). */
export async function refreshTree(): Promise<void> {
  await getVaultPresentation().vaultTree.refresh.refresh();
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
  const sameFolder =
    getHostPresentation().settingsData.get("defaultNoteLocation") ===
    "same-folder";
  const resolved = getVaultPresentation()
    .vaultTree.store.getState()
    .treeIndex.resolveCreationTarget(name, options.sourcePath, sameFolder);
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
    result = await getLiveEndpoints().queries
      .create_note({ name: fileName, parent })
      .then(expectSuccess);
  } catch (err) {
    console.error("[workspaceActions] create_note failed:", err);
    options.notice?.(`Could not create note "${name.trim()}"`);
    return false;
  }
  // The tree refresh is the existing invalidation that rebuilds unresolved
  // link/embed fallbacks in every open editor.
  await getVaultPresentation().vaultTree.refresh.refresh();
  await openNote(result.path, {
    mode: options.mode,
    subpath: options.subpath,
    viewMode: "edit",
  });
  return true;
}

export { openSettings } from "./openSettings";
