import { expectSuccess, queries } from "@workspace/platform";
import type { SearchablePickerOption } from "@workspace/ui/components/searchable-picker";
import { basename, joinPath, normalizePath } from "@workspace/utils";
import type { BaseRow } from "../types";
import { canMovePathIntoFolder } from "./gridDrag";

const VAULT_ROOT_ROW: BaseRow = {
  path: "",
  is_folder: true,
  cells: {},
  group: null,
};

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
    if (nextPath !== normalizePath(sourcePath)) {
      movable.push(sourcePath);
    }
  }
  return movable;
}

/**
 * Build candidate folder rows from all vault folder paths (including Vault root),
 * falling back to `localFolderRows` when `vaultFolderPaths` is unavailable.
 */
export function buildVaultFolderRows(
  vaultFolderPaths: readonly string[] | undefined,
  localFolderRows: readonly BaseRow[],
): BaseRow[] {
  if (!vaultFolderPaths) return [...localFolderRows];
  const seen = new Set<string>();
  const sorted = [...vaultFolderPaths]
    .filter((path) => {
      if (!path || seen.has(path)) return false;
      seen.add(path);
      return true;
    })
    .sort((a, b) => a.localeCompare(b));

  return [
    VAULT_ROOT_ROW,
    ...sorted.map((path) => ({
      path,
      is_folder: true,
      cells: {},
      group: null,
    })),
  ];
}

/**
 * Return valid move-target folders in `candidateFolders` order, excluding self,
 * descendants (`canMovePathIntoFolder`), and folders where every source is
 * already a direct child. Vault root (`""`) is allowed for nested sources.
 */
export function resolveMoveTargets(
  sources: readonly BaseRow[],
  candidateFolders: readonly BaseRow[],
): BaseRow[] {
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

/** Map folder rows to `SearchablePicker` options. */
export function folderMoveOptions(folders: readonly BaseRow[]): SearchablePickerOption[] {
  return folders.map((folder) =>
    folder.path === ""
      ? {
          id: "",
          label: "Vault root",
          icon: "folder",
          keywords: "vault root /",
        }
      : {
          id: folder.path,
          label: folder.path,
          icon: "folder",
          keywords: basename(folder.path),
        },
  );
}

/** Move `sourcePaths` into `targetFolderPath`, skipping no-op moves. */
export async function moveEntriesToFolder(
  sourcePaths: readonly string[],
  targetFolderPath: string,
): Promise<boolean> {
  const movable = filterMovablePaths(sourcePaths, targetFolderPath);
  if (movable.length === 0) return false;
  await queries
    .move_paths({
      source_paths: movable,
      destination_rel_path: targetFolderPath || null,
    })
    .then(expectSuccess);
  return true;
}
