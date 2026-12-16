import { expectSuccess } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";
import type {
  FolderViewLayout,
  FolderViewResult,
  FolderViewSort,
} from "../types";

export const FOLDER_WINDOW_SIZE = 120;

export interface RunFolderWindowInput {
  path: string;
  offset: number;
  count?: number;
  search?: string;
}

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

export interface PatchFolderViewInput {
  path: string;
  layout?: FolderViewLayout;
  sort?: FolderViewSort;
  folders_first?: boolean;
  manual_order?: string[];
  offset?: number;
  count?: number;
  search?: string;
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
    .queries.reset_folder_view(input)
    .then(expectSuccess) as Promise<FolderViewResult>;
}
