import { useState, type MouseEvent as ReactMouseEvent } from "react";
import { commandService } from "@workspace/commands";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { InputClearButton } from "@workspace/ui/components/ui/input-clear-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { Input } from "@workspace/ui/components/ui/input";
import { folderPathFromUri, isFolderUri } from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import { useNoteActions } from "../hooks/useNoteActions";
import { exportCsv } from "../lib/table";
import type {
  BaseLayoutId,
  BaseResult,
  ExtendedBaseConfigPatch,
} from "../types";
import { FilterBuilderPopover } from "./FilterBuilderPopover";
import { FolderBreadcrumbs } from "./FolderBreadcrumbs";
import {
  FolderSelectionControls,
  type FolderToolbarSelection,
} from "./FolderSelectionControls";
import type { BaseSort } from "./ListBody.helpers";
import { PropertiesPickerPopover } from "./PropertiesPickerPopover";
import { GroupPopover, SortPopover } from "./SortGroupPopover";
import { ViewConfigPopover } from "./ViewConfigPopover";

export interface BasesToolbarProps {
  path?: string;
  result: BaseResult | null;
  search: string;
  onSearch: (value: string) => void;
  onView: (name: string) => void;
  onNotice: (message: string) => void;
  patch: (change: ExtendedBaseConfigPatch) => Promise<void>;
  newItem: () => Promise<{ matched: boolean; partial: boolean }>;
  activeViewType?: string;
  onLayoutChange?: (viewType: BaseLayoutId) => void;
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
}: BasesToolbarProps) {
  const services = useViewServices();
  const { openNote } = useNoteActions();
  const [searchOpen, setSearchOpen] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [newMenuOpen, setNewMenuOpen] = useState(false);

  const isFolder = Boolean(path && isFolderUri(path));
  const isVirtualFolder = isFolder && !result?.backing_base_path;
  const folderPath = isFolder && path ? folderPathFromUri(path) : "";
  const effectiveViewType = activeViewType ?? result?.view_type ?? "cards";
  const effectiveSort = activeSort ?? result?.view_state.sort ?? [];
  const sourcePath = result?.backing_base_path ?? path;

  if (selection && selection.selectedPaths.length > 0) {
    return <FolderSelectionControls selection={selection} />;
  }

  const countLabel = result
    ? result.truncated || search.trim().length > 0
      ? `Showing ${result.shown} of ${result.total}`
      : `${result.total} results`
    : null;

  const handleNewItem = () => {
    void newItem()
      .then(({ matched, partial }) => {
        if (!matched) {
          onNotice(
            partial
              ? "Created note — some filter properties were skipped."
              : "Created note does not match the current view filters.",
          );
        }
      })
      .catch((error: unknown) => onNotice(String(error)));
  };

  const handleCreateFolderSubmit = () => {
    const trimmed = folderName.trim();
    if (!trimmed) return;
    setCreatingFolder(false);
    setNewMenuOpen(false);
    setFolderName("");
    void Promise.resolve(onCreateFolder?.(trimmed)).catch((err: unknown) =>
      onNotice(String(err)),
    );
  };

  return (
    <div className="shrink-0 border-b border-[var(--sat-layout-border)]">
      <div
        data-folder-toolbar={isFolder ? "true" : undefined}
        className="flex h-9 items-center gap-1.5 px-3"
      >
        {isFolder && (
          <div className="flex min-w-0 items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Back"
              disabled={canGoBack !== true}
              onClick={() => void commandService.execute("tabs:navigate-back")}
            >
              <Icon name="chevron-left" size={14} />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Forward"
              disabled={canGoForward !== true}
              onClick={() =>
                void commandService.execute("tabs:navigate-forward")
              }
            >
              <Icon name="chevron-right" size={14} />
            </Button>
            <FolderBreadcrumbs
              folderPath={folderPath}
              onNavigate={onNavigateFolder ?? (() => {})}
            />
          </div>
        )}

        <ViewConfigPopover
          result={result}
          isFolder={isFolder}
          isVirtualFolder={isVirtualFolder}
          activeViewType={effectiveViewType}
          foldersFirst={foldersFirst}
          onView={onView}
          onLayoutChange={onLayoutChange}
          onToggleFoldersFirst={onToggleFoldersFirst}
          patch={patch}
          onNotice={onNotice}
        />

        {countLabel && (
          <span className="truncate sat-type-micro tabular-nums text-[var(--sat-text-faint)]">
            {countLabel}
          </span>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <FilterBuilderPopover
            result={result}
            patch={patch}
            onNotice={onNotice}
          />
          <SortPopover
            result={result}
            activeSort={effectiveSort}
            isFolder={isFolder}
            foldersFirst={foldersFirst}
            onSortChange={onSortChange}
            onToggleFoldersFirst={onToggleFoldersFirst}
            patch={patch}
            onNotice={onNotice}
          />
          <GroupPopover result={result} patch={patch} onNotice={onNotice} />
          <PropertiesPickerPopover
            result={result}
            patch={patch}
            onNotice={onNotice}
          />

          <Button
            type="button"
            variant={searchOpen || search.length > 0 ? "secondary" : "ghost"}
            size="icon-xs"
            aria-label="Search this view"
            aria-pressed={searchOpen || search.length > 0}
            onClick={() => {
              if (searchOpen && !search) {
                setSearchOpen(false);
              } else {
                setSearchOpen((prev) => !prev);
              }
            }}
          >
            <Icon name="search" size={14} />
          </Button>

          {isFolder ? (
            <DropdownMenu
              open={newMenuOpen}
              onOpenChange={(nextOpen) => {
                setNewMenuOpen(nextOpen);
                if (!nextOpen) {
                  setCreatingFolder(false);
                  setFolderName("");
                }
              }}
            >
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="default"
                    size="xs"
                    aria-label="New item"
                  >
                    <Icon name="plus" size={12} />
                    <span>New</span>
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem
                  onClick={() => {
                    setNewMenuOpen(false);
                    void Promise.resolve(onCreateNote?.()).catch((err: unknown) =>
                      onNotice(String(err)),
                    );
                  }}
                >
                  <Icon name="new-file" size={14} />
                  <span>New note</span>
                </DropdownMenuItem>
                {creatingFolder ? (
                  <div className="flex items-center gap-1 px-1.5 py-1">
                    <Input
                      aria-label="Folder name"
                      placeholder="Folder name"
                      value={folderName}
                      onChange={(event) => setFolderName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") handleCreateFolderSubmit();
                        if (event.key === "Escape") setCreatingFolder(false);
                      }}
                      className="h-7 flex-1 sat-type-compact"
                    />
                    <Button
                      type="button"
                      variant="default"
                      size="xs"
                      onClick={handleCreateFolderSubmit}
                    >
                      Create
                    </Button>
                  </div>
                ) : (
                  <DropdownMenuItem
                    closeOnClick={false}
                    onClick={() => setCreatingFolder(true)}
                  >
                    <Icon name="folder-plus" size={14} />
                    <span>New folder</span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button
              type="button"
              variant="default"
              size="xs"
              onClick={handleNewItem}
            >
              New
            </Button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="More actions"
                >
                  <span>⋮</span>
                </Button>
              }
            />
            <DropdownMenuContent align="end">
              {onRefresh && (
                <DropdownMenuItem
                  onClick={() =>
                    void Promise.resolve(onRefresh()).catch((err: unknown) =>
                      onNotice(String(err)),
                    )
                  }
                >
                  Refresh
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                disabled={!result}
                onClick={() => result && exportCsv(result)}
              >
                Export CSV
              </DropdownMenuItem>
              {!isVirtualFolder && sourcePath && !isFolderUri(sourcePath) && (
                <DropdownMenuItem onClick={() => openNote(sourcePath)}>
                  Open source
                </DropdownMenuItem>
              )}
              {isFolder && (
                <DropdownMenuItem
                  onClick={() => void services.revealFolder?.(folderPath)}
                >
                  Reveal in file explorer
                </DropdownMenuItem>
              )}
              {isVirtualFolder && (
                <>
                  <DropdownMenuSeparator />
                  {onSaveAsBase && (
                    <DropdownMenuItem
                      onClick={() =>
                        void Promise.resolve(onSaveAsBase()).catch(
                          (err: unknown) => onNotice(String(err)),
                        )
                      }
                    >
                      Save as .base
                    </DropdownMenuItem>
                  )}
                  {onResetToDefault && (
                    <DropdownMenuItem
                      onClick={() =>
                        void Promise.resolve(onResetToDefault()).catch(
                          (err: unknown) => onNotice(String(err)),
                        )
                      }
                    >
                      Reset to default
                    </DropdownMenuItem>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {(searchOpen || search.length > 0) && (
        <div className="border-t border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1.5">
          <div className="relative flex w-full items-center">
            <Icon
              name="search"
              size={13}
              className="pointer-events-none absolute left-2.5 text-[var(--sat-text-muted)]"
            />
            <Input
              aria-label="Search base"
              placeholder="Find…"
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  onSearch("");
                  setSearchOpen(false);
                }
              }}
              className="h-7 w-full pr-7 pl-7 sat-type-compact"
            />
            <InputClearButton
              size="sm"
              label="Clear search"
              className="right-1.5"
              onClick={() => {
                onSearch("");
                setSearchOpen(false);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
