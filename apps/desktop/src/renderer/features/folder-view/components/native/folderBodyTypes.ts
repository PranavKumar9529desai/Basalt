import type { ViewServices } from "@workspace/app-api";
import type { FolderDataSource } from "../../lib/folderDataSource";
import type { FolderSelection } from "../../lib/folderSelection";
import type { MarkdownThumbnailRuntime } from "../../lib/markdownThumbnail";
import type { FolderViewEntry } from "../../types";

export interface FolderBodyOptions {
  readonly data: FolderDataSource;
  readonly selection: FolderSelection;
  readonly folderPath: string;
  readonly thumbnailRuntime: MarkdownThumbnailRuntime;
  readonly onOpenEntry: (
    entry: FolderViewEntry,
    event?: MouseEvent,
    index?: number,
  ) => void;
  readonly onExtendSelection: (
    targetIndex: number,
    anchorIndex: number,
  ) => void;
  readonly onOpenMenu: (
    entry: FolderViewEntry,
    anchor: HTMLElement,
  ) => void;
  readonly onRefresh: () => Promise<void>;
  readonly onReorder: (orderedPaths: string[]) => void;
  readonly onMoveToFolder: (
    sourcePath: string,
    targetFolderPath: string,
  ) => void;
  readonly onMoveSelectedToFolder: (
    sourcePaths: string[],
    targetFolderPath: string,
  ) => void;
  readonly onCreateNoteInFolder: (
    folderPath: string,
  ) => void | Promise<void>;
  readonly onVisibleRangeChange?: (
    start: number,
    end: number,
  ) => void | Promise<unknown>;
  readonly onNotice: (message: string | null) => void;
  readonly services?: ViewServices;
}

export interface FolderBodyHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

export function resolveEntryMenuAnchor(container: HTMLElement): HTMLElement {
  return (
    container.querySelector<HTMLElement>('[data-entry-menu-trigger="true"]') ??
    container
  );
}
