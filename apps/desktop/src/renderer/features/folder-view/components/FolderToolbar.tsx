import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { commandService } from "@workspace/commands";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { Input } from "@workspace/ui/components/ui/input";
import { SearchInput } from "@workspace/ui/components/ui/search-input";
import { SegmentedControl, SegmentedControlItem } from "@workspace/ui/components/ui/segmented-control";
import { Toggle } from "@workspace/ui/components/ui/toggle";
import type { FolderViewLayout, FolderViewSort, FolderViewSortField } from "../types";
import { FolderBreadcrumbs } from "./FolderBreadcrumbs";
import { FolderSelectionControls, type FolderToolbarSelection } from "./FolderSelectionControls";

const SORT_FIELDS: { field: FolderViewSortField; label: string }[] = [
  { field: "name", label: "Name" },
  { field: "modified", label: "Modified" },
  { field: "created", label: "Created" },
  { field: "kind", label: "Kind" },
  { field: "manual", label: "Manual" },
];

export interface FolderToolbarProps {
  folderPath: string;
  totalCount: number;
  search: string;
  onSearch: (value: string) => void;
  layout: FolderViewLayout;
  onLayoutChange: (layout: FolderViewLayout) => void;
  sort: FolderViewSort;
  onSortChange: (sort: FolderViewSort, manualOrder?: string[]) => void;
  foldersFirst: boolean;
  onToggleFoldersFirst: () => void;
  onReset: () => Promise<void> | void;
  onRefresh: () => Promise<void> | void;
  onNavigateFolder: (folderUri: string, event?: ReactMouseEvent) => void;
  onCreateNote: () => Promise<unknown> | void;
  onCreateFolder: (name: string) => Promise<unknown> | void;
  onRevealFolder?: (folderPath: string) => void;
  canGoBack?: boolean;
  canGoForward?: boolean;
  onNotice: (message: string) => void;
  selection?: FolderToolbarSelection;
  currentOrder?: string[];
}

export function FolderToolbar(props: FolderToolbarProps) {
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  if (props.selection && props.selection.selectedPaths.length > 0) {
    return <FolderSelectionControls selection={props.selection} />;
  }

  const { sort, layout } = props;
  const isManual = sort.field === "manual";

  const handleSortField = (field: FolderViewSortField) => {
    if (field === "manual") {
      props.onSortChange({ field: "manual", direction: "asc" }, props.currentOrder);
    } else {
      props.onSortChange({ field, direction: sort.direction });
    }
  };

  const handleCreateFolderSubmit = () => {
    const trimmed = folderName.trim();
    if (!trimmed) return;
    setCreatingFolder(false);
    setNewMenuOpen(false);
    setFolderName("");
    void Promise.resolve(props.onCreateFolder(trimmed)).catch((err: unknown) => props.onNotice(String(err)));
  };

  return (
    <div className="shrink-0">
      <div data-folder-toolbar="true" className="flex h-9 items-center gap-1.5 px-3">
        <div className="flex min-w-0 items-center gap-1">
          <Button
            type="button" variant="ghost" size="icon-xs" aria-label="Back"
            disabled={props.canGoBack !== true}
            onClick={() => void commandService.execute("tabs:navigate-back")}
          >
            <Icon name="chevron-left" size={14} />
          </Button>
          <Button
            type="button" variant="ghost" size="icon-xs" aria-label="Forward"
            disabled={props.canGoForward !== true}
            onClick={() => void commandService.execute("tabs:navigate-forward")}
          >
            <Icon name="chevron-right" size={14} />
          </Button>
          <FolderBreadcrumbs folderPath={props.folderPath} onNavigate={props.onNavigateFolder} />
          <span className="truncate sat-type-micro tabular-nums text-[var(--sat-text-faint)]">
            {props.totalCount} {props.totalCount === 1 ? "item" : "items"}
          </span>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Toggle
            size="icon-xs"
            pressed={searchOpen || props.search.length > 0}
            aria-label="Search this folder"
            className="border-transparent bg-transparent text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] focus-visible:ring-0 data-[pressed]:border-transparent data-[pressed]:bg-[var(--sat-surface-3)] data-[pressed]:text-[var(--sat-text-primary)]"
            onPressedChange={() => {
              if (searchOpen && !props.search) {
                setSearchOpen(false);
              } else {
                setSearchOpen((prev) => !prev);
              }
            }}
          >
            <Icon name="search" size={14} />
          </Toggle>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button type="button" variant="ghost" size="xs" aria-label="Sort" className="gap-1 px-2">
                  <Icon name="sort" size={13} />
                  <span>Sort</span>
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="min-w-44">
              {SORT_FIELDS.map(({ field, label }) => (
                <DropdownMenuItem key={field} onClick={() => handleSortField(field)}>
                  <span className="flex w-4 items-center">
                    {sort.field === field && <Icon name="check" size={13} />}
                  </span>
                  <span>{label}</span>
                </DropdownMenuItem>
              ))}
              {!isManual && (
                <DropdownMenuItem
                  onClick={() => props.onSortChange({ field: sort.field, direction: sort.direction === "asc" ? "desc" : "asc" })}
                >
                  <span className="flex w-4 items-center">
                    <Icon name={sort.direction === "asc" ? "arrow-up" : "arrow-down"} size={13} />
                  </span>
                  <span>{sort.direction === "asc" ? "Ascending" : "Descending"}</span>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={props.onToggleFoldersFirst}>
                <span className="flex w-4 items-center">
                  {props.foldersFirst && <Icon name="check" size={13} />}
                </span>
                <span>Folders first</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <SegmentedControl
            name="folder-layout"
            aria-label="Layout"
            value={layout}
            onValueChange={(next) => props.onLayoutChange(next as FolderViewLayout)}
            className="rounded-[var(--sat-radius-sm)]"
          >
            <SegmentedControlItem value="cards" aria-label="Cards">
              <Icon name="layout-grid" size={13} />
              <span>Cards</span>
            </SegmentedControlItem>
            <SegmentedControlItem value="list" aria-label="List">
              <Icon name="list" size={13} />
              <span>List</span>
            </SegmentedControlItem>
          </SegmentedControl>

          <DropdownMenu
            open={newMenuOpen}
            onOpenChange={(nextOpen) => {
              setNewMenuOpen(nextOpen);
              if (!nextOpen) { setCreatingFolder(false); setFolderName(""); }
            }}
          >
            <DropdownMenuTrigger
              render={
                <Button type="button" variant="secondary" size="xs" aria-label="New item" className="gap-1 px-2.5 font-medium">
                  <Icon name="plus" size={12} />
                  <span>New</span>
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem
                onClick={() => {
                  setNewMenuOpen(false);
                  void Promise.resolve(props.onCreateNote()).catch((err: unknown) => props.onNotice(String(err)));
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
                  <Button type="button" variant="default" size="xs" onClick={handleCreateFolderSubmit}>
                    Create
                  </Button>
                </div>
              ) : (
                <DropdownMenuItem closeOnSelect={false} onClick={() => setCreatingFolder(true)}>
                  <Icon name="folder-plus" size={14} />
                  <span>New folder</span>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button type="button" variant="ghost" size="icon-xs" aria-label="More actions">
                  <span>⋮</span>
                </Button>
              }
            />
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => void Promise.resolve(props.onRefresh()).catch((err: unknown) => props.onNotice(String(err)))}
              >
                Refresh
              </DropdownMenuItem>
              {props.onRevealFolder && (
                <DropdownMenuItem onClick={() => props.onRevealFolder?.(props.folderPath)}>
                  Reveal in file explorer
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => void Promise.resolve(props.onReset()).catch((err: unknown) => props.onNotice(String(err)))}
              >
                Reset view
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {(searchOpen || props.search.length > 0) && (
        <div className="px-3 pt-1.5 pb-1">
          <SearchInput
            ref={searchInputRef}
            aria-label="Search in folder"
            placeholder="Search…"
            value={props.search}
            showClear
            groupClassName="rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] [&>[data-slot=input]]:focus-visible:ring-0"
            onChange={(event) => props.onSearch(event.target.value)}
            onEscape={() => {
              props.onSearch("");
              setSearchOpen(false);
            }}
            onClear={() => {
              props.onSearch("");
              setSearchOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}
