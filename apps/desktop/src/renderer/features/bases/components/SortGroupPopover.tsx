import { useState } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { SearchablePicker } from "@workspace/ui/components/searchable-picker";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";
import { collectAvailableProperties, formatPropertyLabel } from "../lib/table";
import type { BaseResult, ExtendedBaseConfigPatch } from "../types";
import type { BaseSort } from "./ListBody.helpers";

export interface SortPopoverProps {
  result: BaseResult | null;
  activeSort: BaseSort[];
  isFolder: boolean;
  foldersFirst: boolean;
  onSortChange?: (sort: BaseSort[]) => void;
  onToggleFoldersFirst?: () => void;
  patch: (change: ExtendedBaseConfigPatch) => Promise<void>;
  onNotice: (message: string) => void;
}

export function SortPopover({
  result,
  activeSort,
  isFolder,
  foldersFirst,
  onSortChange,
  onToggleFoldersFirst,
  patch,
  onNotice,
}: SortPopoverProps) {
  const [open, setOpen] = useState(false);
  const availableProps = collectAvailableProperties(result);
  const sortOptions = isFolder
    ? [...availableProps, "manual"]
    : availableProps;

  const commitSort = (next: BaseSort[]) => {
    if (onSortChange && isFolder) {
      onSortChange(next);
      return;
    }
    void patch({ sort: next.length ? next : null }).catch((err: unknown) =>
      onNotice(String(err)),
    );
  };

  const toggleSort = (id: string) => {
    const current = activeSort.find((entry) => entry.property === id);
    const direction = current
      ? current.direction === "asc"
        ? "desc"
        : null
      : "asc";
    const next: BaseSort[] = direction
      ? current
        ? activeSort.map((entry) =>
            entry.property === id ? { ...entry, direction } : entry,
          )
        : [{ property: id, direction }, ...activeSort]
      : activeSort.filter((entry) => entry.property !== id);
    commitSort(next);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button type="button" variant="ghost" size="xs">
            <Icon name="sort" size={13} />
            <span>Sort</span>
            {activeSort.length > 0 && (
              <span className="sat-type-micro text-[var(--sat-text-muted)]">
                ({activeSort.length})
              </span>
            )}
          </Button>
        }
      />
      <PopoverContent align="end" className="p-1.5">
        {activeSort.length > 0 && (
          <div className="flex flex-col gap-1 border-b border-[var(--sat-layout-border)] pb-1.5">
            {activeSort.map((entry) => (
              <div
                key={entry.property}
                className="flex items-center justify-between gap-1 px-1"
              >
                <span className="truncate sat-type-compact text-[var(--sat-text-primary)]">
                  {entry.property === "manual"
                    ? "Manual"
                    : formatPropertyLabel(entry.property, result)}
                </span>
                <div className="flex items-center gap-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() =>
                      commitSort(
                        activeSort.map((s) =>
                          s.property === entry.property
                            ? {
                                ...s,
                                direction:
                                  s.direction === "asc" ? "desc" : "asc",
                              }
                            : s,
                        ),
                      )
                    }
                  >
                    <Icon
                      name={entry.direction === "asc" ? "arrow-up" : "arrow-down"}
                      size={12}
                    />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove sort ${entry.property}`}
                    onClick={() =>
                      commitSort(
                        activeSort.filter((s) => s.property !== entry.property),
                      )
                    }
                  >
                    <Icon name="close" size={12} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
        <SearchablePicker
          options={sortOptions.map((id) => {
            const active = activeSort.find((s) => s.property === id);
            return {
              id,
              label:
                id === "manual" ? "Manual" : formatPropertyLabel(id, result),
              trailingLabel: active ? active.direction.toUpperCase() : undefined,
            };
          })}
          selectedId={activeSort[0]?.property}
          closeOnSelect={false}
          searchPlaceholder="Sort by…"
          listLabel="Sort properties"
          onSelect={(opt) => toggleSort(opt.id)}
          footerActions={
            isFolder && onToggleFoldersFirst
              ? [
                  {
                    id: "folders-first",
                    label: foldersFirst
                      ? "Folders first: On"
                      : "Folders first: Off",
                    icon: "folder",
                    onSelect: onToggleFoldersFirst,
                  },
                ]
              : undefined
          }
          onEscape={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}

export interface GroupPopoverProps {
  result: BaseResult | null;
  patch: (change: ExtendedBaseConfigPatch) => Promise<void>;
  onNotice: (message: string) => void;
}

export function GroupPopover({ result, patch, onNotice }: GroupPopoverProps) {
  const [open, setOpen] = useState(false);
  const group = result?.view_state.group_by ?? null;
  const availableProps = collectAvailableProperties(result);

  const run = (change: ExtendedBaseConfigPatch) => {
    void patch(change).catch((err: unknown) => onNotice(String(err)));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button type="button" variant="ghost" size="xs">
            <Icon name="layers" size={13} />
            <span>Group</span>
            {group && (
              <span className="sat-type-micro text-[var(--sat-text-muted)]">
                ({formatPropertyLabel(group.property, result)})
              </span>
            )}
          </Button>
        }
      />
      <PopoverContent align="end" className="p-1.5">
        <SearchablePicker
          options={availableProps.map((id) => ({
            id,
            label: formatPropertyLabel(id, result),
          }))}
          selectedId={group?.property}
          searchPlaceholder="Group by…"
          listLabel="Group properties"
          onSelect={(opt) => {
            const nextDir =
              group?.property === opt.id && group.direction === "asc"
                ? "desc"
                : "asc";
            run({ group_by: { property: opt.id, direction: nextDir } });
            setOpen(false);
          }}
          footerActions={
            group
              ? [
                  {
                    id: "clear-group",
                    label: "Clear grouping",
                    icon: "close",
                    onSelect: () => {
                      run({ group_by: null });
                      setOpen(false);
                    },
                  },
                ]
              : undefined
          }
          onEscape={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}
