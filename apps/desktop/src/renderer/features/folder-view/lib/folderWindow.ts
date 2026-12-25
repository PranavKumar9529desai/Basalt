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

export interface ResetFolderViewInput {
  path: string;
  offset?: number;
  count?: number;
  search?: string;
}

/** Host persistence port for folder window reads and view-state mutations. */
export interface FolderViewWindowPort {
  runWindow(input: RunFolderWindowInput): Promise<FolderViewResult>;
  patchView(input: PatchFolderViewInput): Promise<FolderViewResult>;
  resetView(input: ResetFolderViewInput): Promise<FolderViewResult>;
}
