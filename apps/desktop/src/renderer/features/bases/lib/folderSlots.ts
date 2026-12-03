import { basename, folderPathFromUri, isFolderUri, normalizePath } from "@workspace/utils";

const PREVIEW_SLOTS = 3;

export type FolderPreviewSlot =
  | { kind: "file"; path: string }
  | { kind: "folder"; path: string | null }
  | { kind: "blank" };

export function isFolderChild(path: string): boolean {
  return isFolderUri(path) || path.endsWith("/");
}

export function folderTileLabel(path: string | null): string {
  if (!path) return "Subfolder";
  const resolved = isFolderUri(path) ? folderPathFromUri(path) : path;
  const normalized = normalizePath(resolved);
  return basename(normalized) || normalized || "Subfolder";
}

export function buildPreviewSlots(
  previewChildren: readonly string[],
  childCount: number,
): FolderPreviewSlot[] {
  if (childCount === 0) return [{ kind: "blank" }];

  const slots: FolderPreviewSlot[] = [];
  for (const child of previewChildren.slice(0, PREVIEW_SLOTS)) {
    if (isFolderChild(child)) {
      slots.push({ kind: "folder", path: child });
    } else {
      slots.push({ kind: "file", path: child });
    }
  }

  // `preview_children` lists immediate files only; if `child_count` exceeds them,
  // the remaining immediate entries are subfolders.
  const missingSubfolders = Math.max(
    0,
    Math.min(PREVIEW_SLOTS, childCount) - slots.length,
  );
  for (let i = 0; i < missingSubfolders; i += 1) {
    slots.push({ kind: "folder", path: null });
  }

  while (slots.length < PREVIEW_SLOTS) {
    slots.push({ kind: "blank" });
  }

  return slots;
}
