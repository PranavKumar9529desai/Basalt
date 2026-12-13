import {
  basename,
  folderPathFromUri,
  folderUriFor,
  isFolderUri,
  joinPath,
  label,
  segmentsOf,
} from "@workspace/utils";
import { editorControllerRegistry } from "../../features/editor";
import {
  useTabsStore,
  type TabModel,
  type TabsState,
} from "../../features/tabs";
import { getAppRuntime } from "./appRuntimeRef";
import { repointLeafPaths } from "./workspaceLeaves";

export interface PathMove {
  from: string;
  to: string;
}

function movedPath(path: string, moves: PathMove[]): string | undefined {
  if (isFolderUri(path)) {
    const moved = movedPath(folderPathFromUri(path), moves);
    return moved !== undefined ? folderUriFor(moved) : undefined;
  }
  const exact = moves.find((move) => move.from === path);
  if (exact) return exact.to;
  const segments = segmentsOf(path);
  for (const { from, to } of moves) {
    const source = segmentsOf(from);
    if (source.length === 0 || source.length > segments.length) continue;
    if (!source.every((segment, index) => segments[index] === segment))
      continue;
    const suffix = segments.slice(source.length).join("/");
    return suffix ? joinPath(to, suffix) : joinPath(to, basename(from));
  }
  return undefined;
}

function applyPathMoves(moves: PathMove[]): void {
  useTabsStore.setState((state) => {
    const tabs: Record<string, TabModel> = {};
    let changed = false;
    for (const [id, tab] of Object.entries(state.tabs)) {
      const to = movedPath(tab.path, moves);
      const history = tab.history?.map((entry) => {
        const movedTo = movedPath(entry.path, moves);
        return movedTo
          ? { ...entry, path: movedTo, title: label(movedTo) }
          : entry;
      });
      const historyChanged =
        history !== undefined &&
        history.some((entry, index) => entry !== tab.history?.[index]);
      if (!to && !historyChanged) {
        tabs[id] = tab;
        continue;
      }
      changed = true;
      tabs[id] = {
        ...tab,
        ...(to ? { path: to, title: label(to) } : {}),
        ...(history && historyChanged ? { history } : {}),
      };
    }
    if (!changed) return state;
    return {
      tabs: tabs as TabsState["tabs"],
      persistVersion: state.persistVersion + 1,
    };
  });
}

/**
 * The single move/rename protocol: flush dirty buffers, perform the disk move,
 * re-key editor documents, repoint tabs, then refresh the tree. Callers supply
 * only the mutation and the tree refresh — the raw tab update is private here.
 */
export async function repointPaths(
  applyMove: () => Promise<PathMove[]>,
  refreshTree: () => Promise<void>,
): Promise<void> {
  await editorControllerRegistry.flushAllDirty();
  const moves = await applyMove();
  editorControllerRegistry.rekeyPaths(moves);
  const runtime = getAppRuntime();
  if (runtime) repointLeafPaths(runtime.workspace, moves);
  applyPathMoves(moves);
  await refreshTree();
}
