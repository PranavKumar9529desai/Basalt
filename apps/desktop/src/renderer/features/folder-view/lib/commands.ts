import { expectSuccess } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";
import {
  FOLDER_WINDOW_SIZE,
  type PatchFolderViewInput,
  type ResetFolderViewInput,
  type RunFolderWindowInput,
} from "./folderWindow";
import type { FolderViewResult } from "../types";

export { FOLDER_WINDOW_SIZE } from "./folderWindow";
export type {
  PatchFolderViewInput,
  RunFolderWindowInput,
} from "./folderWindow";

export async function runFolderViewWindow(
  input: RunFolderWindowInput,
): Promise<FolderViewResult> {
  return getViewEndpoints()
    .queries.run_folder_view_window({
      path: input.path,
      offset: input.offset,
      count: input.count ?? FOLDER_WINDOW_SIZE,
      search: input.search?.trim() ? input.search.trim() : undefined,
    })
    .then(expectSuccess) as Promise<FolderViewResult>;
}

export async function patchFolderView(
  input: PatchFolderViewInput,
): Promise<FolderViewResult> {
  return getViewEndpoints()
    .queries.patch_folder_view(input)
    .then(expectSuccess) as Promise<FolderViewResult>;
}

export async function resetFolderView(input: {
  path: string;
  offset?: number;
  count?: number;
  search?: string;
}): Promise<FolderViewResult> {
  return getViewEndpoints()
    .queries.reset_folder_view(input as ResetFolderViewInput)
    .then(expectSuccess) as Promise<FolderViewResult>;
}
