import { useState } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { Toggle } from "@workspace/ui/components/ui/toggle";
import { SearchInput } from "@workspace/ui/components/ui/search-input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { useNoteActions } from "../hooks/useNoteActions";
import { exportCsv } from "../lib/table";
import type {
  BaseResult,
  ExtendedBaseConfigPatch,
} from "../types";
import { FilterBuilderPopover } from "./FilterBuilderPopover";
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
  activeSort?: BaseSort[];
  onRefresh?: () => Promise<void> | void;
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
  activeSort,
  onRefresh,
}: BasesToolbarProps) {
  const { openNote } = useNoteActions();
  const [searchOpen, setSearchOpen] = useState(false);

  const effectiveViewType = activeViewType ?? result?.view_type ?? "cards";
  const effectiveSort = activeSort ?? result?.view_state.sort ?? [];
  const sourcePath = result?.backing_base_path ?? path;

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

  return (
    <div className="shrink-0">
      <div className="flex h-9 items-center gap-1.5 px-3">
        <ViewConfigPopover
          result={result}
          activeViewType={effectiveViewType}
          onView={onView}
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
            patch={patch}
            onNotice={onNotice}
          />
          <GroupPopover result={result} patch={patch} onNotice={onNotice} />
          <PropertiesPickerPopover
            result={result}
            patch={patch}
            onNotice={onNotice}
          />

          <Toggle
            size="icon-xs"
            pressed={searchOpen || search.length > 0}
            aria-label="Search this view"
            onPressedChange={() => {
              if (searchOpen && !search) {
                setSearchOpen(false);
              } else {
                setSearchOpen((prev) => !prev);
              }
            }}
          >
            <Icon name="search" size={14} />
          </Toggle>

          <Button
            type="button"
            variant="secondary"
            size="xs"
            aria-label="New"
            className="gap-1 border border-[var(--sat-accent-fill)]/25 bg-[var(--sat-accent-fill)]/12 px-2.5 font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-accent-fill)]/20"
            onClick={handleNewItem}
          >
            <Icon name="plus" size={12} />
            <span>New</span>
          </Button>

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
              {sourcePath && (
                <DropdownMenuItem onClick={() => openNote(sourcePath)}>
                  Open source
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {(searchOpen || search.length > 0) && (
        <div className="px-3 pt-1.5 pb-1">
          <SearchInput
            aria-label="Search base"
            placeholder="Find…"
            value={search}
            showClear
            onChange={(event) => onSearch(event.target.value)}
            onEscape={() => {
              onSearch("");
              setSearchOpen(false);
            }}
            onClear={() => {
              onSearch("");
              setSearchOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}
