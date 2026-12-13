import {
  folderPathFromUri,
  folderUriFor,
  isFolderUri,
  migrateLegacyVaultPath,
  normalizePath,
} from "@workspace/utils";

const VIEW_URI_PREFIX = "view://";

/** Canonical vault-relative spelling for a persisted path. Virtual view URIs
 *  and folder URIs keep their scheme; everything else is vault-relative with
 *  forward slashes. */
export function canonicalVaultPath(path: string, vaultPath = ""): string {
  if (path.startsWith(VIEW_URI_PREFIX)) return path;
  if (isFolderUri(path)) return folderUriFor(folderPathFromUri(path));
  const relative = migrateLegacyVaultPath(vaultPath, path);
  return relative === null ? path : normalizePath(relative);
}
