import { expectSuccess } from "@workspace/platform";
import {
  getViewEndpoints,
  type PathMove,
  type ViewServices,
} from "@workspace/views";
import type { SearchablePickerOption } from "@workspace/ui/components/searchable-picker";
import { basename, joinPath, normalizePath } from "@workspace/utils";
import type { FolderPathRow } from "../types";
import { canMovePathIntoFolder } from "./gridDrag";

const VAULT_ROOT_ROW: FolderPathRow = { path: "", is_folder: true };

/** Strip no-op moves where a source is already a direct child of `targetFolderPath`. */
export function filterMovablePaths(
  sourcePaths: readonly string[],
  targetFolderPath: string,
): string[] {
  const seen = new Set<string>();
  const movable: string[] = [];
  for (const sourcePath of sourcePaths) {
    if (!sourcePath || seen.has(sourcePath)) continue;
    seen.add(sourcePath);
    const nextPath = normalizePath(joinPath(targetFolderPath, basename(sourcePath)));
    if (nextPath !== normalizePath(sourcePath)) movable.push(sourcePath);
  }
  return movable;
}

export function buildVaultFolderRows(
  vaultFolderPaths: readonly string[] | undefined,
  localFolderRows: readonly FolderPathRow[],
): FolderPathRow[] {
  if (!vaultFolderPaths) return [...localFolderRows];
  const seen = new Set<string>();
  const sorted = [...vaultFolderPaths]
    .filter((path) => {
      if (!path || seen.has(path)) return false;
      seen.add(path);
      return true;
    })
    .sort((a, b) => a.localeCompare(b));
  return [VAULT_ROOT_ROW, ...sorted.map((path) => ({ path, is_folder: true }))];
}

export function resolveMoveTargets(
  sources: readonly FolderPathRow[],
  candidateFolders: readonly FolderPathRow[],
): FolderPathRow[] {
  if (sources.length === 0) return [];
  const sourcePaths = sources.map((source) => source.path);
  return candidateFolders.filter((folder) => {
    if (!folder.is_folder) return false;
    if (folder.path !== "") {
      const allAllowed = sources.every((source) =>
        canMovePathIntoFolder(source.path, folder.path, Boolean(source.is_folder)),
      );
      if (!allAllowed) return false;
    }
    return filterMovablePaths(sourcePaths, folder.path).length > 0;
  });
}

export function folderMoveOptions(folders: readonly FolderPathRow[]): SearchablePickerOption[] {
  return folders.map((folder) =>
    folder.path === ""
      ? { id: "", label: "Vault root", icon: "folder", keywords: "vault root /" }
      : { id: folder.path, label: folder.path, icon: "folder", keywords: basename(folder.path) },
  );
}

export async function moveEntriesToFolder(
  sourcePaths: readonly string[],
  targetFolderPath: string,
  runPathMove: ViewServices["runPathMove"],
): Promise<boolean> {
  const movable = filterMovablePaths(sourcePaths, targetFolderPath);
  if (movable.length === 0) return false;
  const moves = movable.map((path) => ({
    from: path,
    to: normalizePath(joinPath(targetFolderPath, basename(path))),
  }));
  const applyMove = async (): Promise<PathMove[]> => {
    await getViewEndpoints().queries
      .move_paths({ source_paths: movable, destination_rel_path: targetFolderPath || null })
      .then(expectSuccess);
    return moves;
  };
  if (runPathMove) await runPathMove(applyMove);
  else await applyMove();
  return true;
}
