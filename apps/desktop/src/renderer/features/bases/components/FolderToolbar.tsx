import { useState, type MouseEvent as ReactMouseEvent } from "react";
import { commandService } from "@workspace/commands";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { Input } from "@workspace/ui/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import { basename } from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import { useNoteActions } from "../hooks/useNoteActions";
import type { BaseResult } from "../types";
import { FolderBreadcrumbs } from "./FolderBreadcrumbs";
import {
  FolderSelectionControls,
  type FolderToolbarSelection,
} from "./FolderSelectionControls";
import { type BaseSort, nextColumnSort } from "./ListBody.helpers";

export type { FolderToolbarSelection } from "./FolderSelectionControls";

const FOLDER_SORT_OPTIONS: Array<{ id: string; label: string }> = [
  { id: "file.name", label: "Title" },
  { id: "file.mtime", label: "Last modified" },
  { id: "file.ctime", label: "Date created" },
  { id: "file.ext", label: "Kind" },
  { id: "manual", label: "Manual" },
];

export interface FolderToolbarProps {
  folderPath: string;
  result: BaseResult | null;
  search: string;
  onSearch: (value: string) => void;
  activeViewType: string;
  onLayoutChange?: (viewType: "cards" | "list") => void;
  activeSort: BaseSort[];
  onSortChange?: (sort: BaseSort[]) => void;
  foldersFirst: boolean;
  onToggleFoldersFirst?: () => void;
  onResetToDefault?: () => Promise<void> | void;
  onSaveAsBase?: () => Promise<void> | void;
  onNavigateFolder?: (folderUri: string, event?: ReactMouseEvent) => void;
  onCreateNote?: () => Promise<unknown> | void;
  onCreateFolder?: (name: string) => Promise<unknown> | void;
  onRefresh?: () => Promise<void> | void;
  onNotice: (message: string) => void;
  canGoBack?: boolean;
  canGoForward?: boolean;
  selection?: FolderToolbarSelection;
}

export function FolderToolbar({
  folderPath,
  result,
  search,
  onSearch,
  activeViewType,
  onLayoutChange,
  activeSort,
  onSortChange,
  foldersFirst,
  onToggleFoldersFirst,
  onResetToDefault,
  onSaveAsBase,
  onNavigateFolder,
  onCreateNote,
  onCreateFolder,
  onRefresh,
  onNotice,
  canGoBack,
  canGoForward,
  selection,
}: FolderToolbarProps) {
  const services = useViewServices();
  const { openNote } = useNoteActions();
  const [searchOpen, setSearchOpen] = useState(false);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderName, setFolderName] = useState("");

  const primarySort = activeSort[0];
  const currentSortProperty = primarySort?.property ?? "file.name";
  const currentDirection = primarySort?.direction ?? "asc";
  const isManualSort = currentSortProperty === "manual";
  // Availability belongs to this folder's own tab, supplied by the rendering
  // view (BasesView reads ViewProps.tab.history). The global command predicate
  // describes the focused pane, which can be another tab entirely.
  const navButtons: Array<{
    label: string;
    icon: "chevron-left" | "chevron-right";
    commandId: "tabs:navigate-back" | "tabs:navigate-forward";
    enabled: boolean;
  }> = [
    {
      label: "Back",
      icon: "chevron-left",
      commandId: "tabs:navigate-back",
      enabled: canGoBack === true,
    },
    {
      label: "Forward",
      icon: "chevron-right",
      commandId: "tabs:navigate-forward",
      enabled: canGoForward === true,
    },
  ];

  const handleHistoryNav = (entry: (typeof navButtons)[number]) => {
    if (!entry.enabled) return;
    commandService.execute(entry.commandId);
  };

  const handleNavigate = (folderUri: string, event?: ReactMouseEvent) => {
    if (onNavigateFolder) {
      onNavigateFolder(folderUri, event);
    } else {
      openNote(folderUri, event);
    }
  };

  const handleCreateNote = () => {
    setNewMenuOpen(false);
    setCreatingFolder(false);
    void Promise.resolve(onCreateNote?.()).catch((error: unknown) =>
      onNotice(String(error)),
    );
  };

  const handleCreateFolder = () => {
    const trimmed = folderName.trim() || "Untitled folder";
    setFolderName("");
    setCreatingFolder(false);
    setNewMenuOpen(false);
    void Promise.resolve(onCreateFolder?.(trimmed)).catch((error: unknown) =>
      onNotice(String(error)),
    );
  };

  const handleDirectionChange = (direction: "asc" | "desc") => {
    const rest = activeSort.filter((entry) => entry.property !== currentSortProperty);
    onSortChange?.([{ property: currentSortProperty, direction }, ...rest]);
  };

  if (selection && selection.selectedPaths.length > 0) {
    return <FolderSelectionControls selection={selection} />;
  }

  return (
    <div className="shrink-0">
      <div
        data-folder-toolbar="true"
        className="flex h-9 items-center gap-2 px-3"
      >
        <div className="flex shrink-0 items-center gap-1">
          {navButtons.map((entry) => (
            <Tooltip key={entry.label}>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={entry.label}
                    disabled={!entry.enabled}
                    onClick={() => handleHistoryNav(entry)}
                    className={cn(
                      "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
                      !entry.enabled && "opacity-40 pointer-events-none",
                    )}
                  >
                    <Icon name={entry.icon} size={14} />
                  </Button>
                }
              />
              <TooltipContent side="bottom">
                <span>{entry.label}</span>
              </TooltipContent>
            </Tooltip>
          ))}
        </div>

        <div className="flex min-w-0 flex-1 items-center gap-2">
          <FolderBreadcrumbs folderPath={folderPath} onNavigate={handleNavigate} />
          {!searchOpen && result && (
            <span className="shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-faint)]">
              {result.total}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {searchOpen && (
            <Input
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  onSearch("");
                  setSearchOpen(false);
                }
              }}
              placeholder="Find..."
              aria-label="Find in this view"
              className="h-6 w-44 sat-type-compact"
            />
          )}

          <DropdownMenu
            open={newMenuOpen}
            onOpenChange={(open) => {
              setNewMenuOpen(open);
              if (!open) {
                setCreatingFolder(false);
                setFolderName("");
              }
            }}
          >
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="New item"
                />
              }
            >
              <Icon name="plus" size={14} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuItem onClick={handleCreateNote}>
                <Icon name="file-plus" size={14} />
                New note
              </DropdownMenuItem>
              <DropdownMenuItem
                closeOnClick={false}
                onClick={() => setCreatingFolder((open) => !open)}
              >
                <Icon name="folder-plus" size={14} />
                New folder
              </DropdownMenuItem>
              {creatingFolder && (
                <div className="flex items-center gap-1 px-1.5 pt-1.5 pb-0.5">
                  <Input
                    aria-label="Subfolder name"
                    value={folderName}
                    onChange={(event) => setFolderName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        event.stopPropagation();
                        handleCreateFolder();
                      } else if (event.key !== "Escape") {
                        event.stopPropagation();
                      }
                    }}
                    placeholder="Folder name"
                    className="h-6 min-w-0 flex-1 sat-type-compact"
                  />
                  <Button type="button" size="xs" onClick={handleCreateFolder}>
                    Create
                  </Button>
                </div>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  aria-label="View and sort"
                  className="gap-1"
                />
              }
            >
              <Icon
                name={activeViewType === "list" ? "list" : "layout-grid"}
                size={14}
              />
              <span>{activeViewType === "list" ? "List" : "Grid"}</span>
              <Icon name="chevron-down" size={12} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Layout</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => onLayoutChange?.("cards")}>
                  <Icon name="layout-grid" size={14} />
                  <span>Grid</span>
                  {activeViewType !== "list" && (
                    <Icon name="check" size={13} className="ml-auto" />
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onLayoutChange?.("list")}>
                  <Icon name="list" size={14} />
                  <span>List</span>
                  {activeViewType === "list" && (
                    <Icon name="check" size={13} className="ml-auto" />
                  )}
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Sort by</DropdownMenuLabel>
                {FOLDER_SORT_OPTIONS.map((option) => {
                  const isActive = currentSortProperty === option.id;
                  return (
                    <DropdownMenuItem
                      key={option.id}
                      onClick={() =>
                        onSortChange?.(nextColumnSort(activeSort, option.id))
                      }
                    >
                      <span>{option.label}</span>
                      {isActive && (
                        <Icon
                          name={currentDirection === "desc" ? "arrow-down" : "arrow-up"}
                          size={12}
                          className="ml-auto"
                        />
                      )}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => handleDirectionChange("asc")}>
                <Icon name="arrow-up" size={14} />
                <span>Ascending</span>
                {currentDirection === "asc" && (
                  <Icon name="check" size={13} className="ml-auto" />
                )}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleDirectionChange("desc")}>
                <Icon name="arrow-down" size={14} />
                <span>Descending</span>
                {currentDirection === "desc" && (
                  <Icon name="check" size={13} className="ml-auto" />
                )}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem
                checked={!isManualSort && foldersFirst}
                disabled={isManualSort}
                onClick={() => onToggleFoldersFirst?.()}
              >
                Folders first
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() =>
                  void Promise.resolve(onResetToDefault?.()).catch((error: unknown) =>
                    onNotice(String(error)),
                  )
                }
              >
                <Icon name="rotate-ccw" size={14} />
                <span>Reset to default</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  void Promise.resolve(onSaveAsBase?.()).catch((error: unknown) =>
                    onNotice(String(error)),
                  )
                }
              >
                <Icon name="save" size={14} />
                <span>Save as .base</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => setSearchOpen((open) => !open)}
            aria-label="Search this view"
          >
            <Icon name="search" size={14} />
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="More folder actions"
                />
              }
            >
              <Icon name="dots" size={14} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuItem onClick={() => void onRefresh?.()}>
                <Icon name="refresh" size={14} />
                Refresh
              </DropdownMenuItem>
              {services.revealFolder && (
                <DropdownMenuItem
                  onClick={() => services.revealFolder?.(folderPath)}
                >
                  <Icon name="folder-open" size={14} />
                  Reveal in file explorer
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onClick={() => {
                  void navigator.clipboard?.writeText(folderPath || "/");
                }}
              >
                <Icon name="copy" size={14} />
                Copy folder path
              </DropdownMenuItem>
              {result?.backing_base_path && (
                <DropdownMenuItem
                  onClick={() =>
                    openNote(result.backing_base_path!, "current")
                  }
                >
                  <Icon name="settings" size={14} />
                  Open {basename(result.backing_base_path)}
                </DropdownMenuItem>
              )}
              {services.openSearch && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => services.openSearch?.(search)}
                  >
                    <Icon name="search" size={14} />
                    Search entire vault
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
}
