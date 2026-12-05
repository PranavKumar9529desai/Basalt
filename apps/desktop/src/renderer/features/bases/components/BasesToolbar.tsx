import type { MouseEvent as ReactMouseEvent } from "react";
import type { BaseConfigPatch } from "@workspace/platform";
import { folderPathFromUri, isFolderUri } from "@workspace/utils";
import type { BaseResult } from "../types";
import { FolderToolbar, type FolderToolbarSelection } from "./FolderToolbar";
import { StandardBasesToolbar } from "./BasesToolbar.standard";
import type { BaseSort } from "./ListBody.helpers";

interface ToolbarProps {
  path?: string;
  result: BaseResult | null;
  search: string;
  onSearch: (value: string) => void;
  onView: (name: string) => void;
  onNotice: (message: string) => void;
  patch: (change: BaseConfigPatch) => Promise<void>;
  newItem: () => Promise<{ matched: boolean; partial: boolean }>;
  activeViewType?: string;
  onLayoutChange?: (viewType: "cards" | "list") => void;
  activeSort?: BaseSort[];
  onSortChange?: (sort: BaseSort[]) => void;
  foldersFirst?: boolean;
  onToggleFoldersFirst?: () => void;
  onResetToDefault?: () => Promise<void> | void;
  onSaveAsBase?: () => Promise<void> | void;
  onNavigateFolder?: (folderUri: string, event?: ReactMouseEvent) => void;
  onCreateNote?: () => Promise<unknown> | void;
  onCreateFolder?: (name: string) => Promise<unknown> | void;
  onRefresh?: () => Promise<void> | void;
  canGoBack?: boolean;
  canGoForward?: boolean;
  selection?: FolderToolbarSelection;
}

export function BasesToolbar({
  path,
  result,
  search,
  onSearch,
  onView,
  onNotice,
  patch,
  newItem,
  activeViewType,
  onLayoutChange,
  activeSort,
  onSortChange,
  foldersFirst = true,
  onToggleFoldersFirst,
  onResetToDefault,
  onSaveAsBase,
  onNavigateFolder,
  onCreateNote,
  onCreateFolder,
  onRefresh,
  canGoBack,
  canGoForward,
  selection,
}: ToolbarProps) {
  if (path && isFolderUri(path)) {
    return (
      <FolderToolbar
        folderPath={folderPathFromUri(path)}
        result={result}
        search={search}
        onSearch={onSearch}
        activeViewType={activeViewType ?? result?.view_type ?? "cards"}
        onLayoutChange={onLayoutChange}
        activeSort={activeSort ?? result?.view_state.sort ?? []}
        onSortChange={onSortChange}
        foldersFirst={foldersFirst}
        onToggleFoldersFirst={onToggleFoldersFirst}
        onResetToDefault={onResetToDefault}
        onSaveAsBase={onSaveAsBase}
        onNavigateFolder={onNavigateFolder}
        onCreateNote={onCreateNote}
        onCreateFolder={onCreateFolder}
        onRefresh={onRefresh}
        onNotice={onNotice}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        selection={selection}
      />
    );
  }

  return (
    <StandardBasesToolbar
      result={result}
      search={search}
      onSearch={onSearch}
      onView={onView}
      onNotice={onNotice}
      patch={patch}
      newItem={newItem}
    />
  );
}
