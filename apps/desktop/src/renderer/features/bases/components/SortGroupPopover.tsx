import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { reorderIds, SearchablePicker } from "@workspace/ui/components/searchable-picker";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";
import { targetIndexForSlots, type DragSlot } from "@workspace/ui/lib/dragTarget";
import { useListReflow } from "@workspace/ui/lib/useListReflow";
import { cn } from "@workspace/ui/lib/utils";
import { catalogPickerOptions, formatPropertyLabel } from "../lib/table";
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

const DIRECTION_PILL_CLASS =
  "inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--sat-surface-3)] px-2 py-0.5 sat-type-micro text-[var(--sat-text-primary)]";

function DirectionPill({
  direction,
  property,
  onToggle,
}: {
  direction: BaseSort["direction"];
  property: string;
  onToggle: () => void;
}) {
  const text = direction === "asc" ? "Asc" : "Desc";
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      aria-label={`Toggle sort direction for ${property} (currently ${direction === "asc" ? "ascending" : "descending"})`}
      onClick={onToggle}
      className={cn(DIRECTION_PILL_CLASS, "hover:bg-[var(--sat-surface-4)]")}
    >
      <Icon name={direction === "asc" ? "arrow-up" : "arrow-down"} size={11} />
      <span>{text}</span>
    </Button>
  );
}

function DirectionBadge({ direction }: { direction: BaseSort["direction"] }) {
  return (
    <span className={DIRECTION_PILL_CLASS}>
      <Icon name={direction === "asc" ? "arrow-up" : "arrow-down"} size={11} />
      <span>{direction === "asc" ? "Asc" : "Desc"}</span>
    </span>
  );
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
  const [previewSort, setPreviewSort] = useState<BaseSort[] | null>(null);
  const sortOptions = catalogPickerOptions(result);
  const pickerOptions = isFolder
    ? [...sortOptions, { id: "manual", label: "Manual" }]
    : sortOptions;
  const displaySort = previewSort ?? activeSort;
  const activeListRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useListReflow(
    activeListRef,
    displaySort.map((entry) => entry.property),
    true,
  );

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const labelFor = (property: string) =>
    property === "manual" ? "Manual" : formatPropertyLabel(property, result);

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
        : [...activeSort, { property: id, direction }]
      : activeSort.filter((entry) => entry.property !== id);
    commitSort(next);
  };

  const toggleDirection = (property: string) => {
    commitSort(
      activeSort.map((entry) =>
        entry.property === property
          ? {
              ...entry,
              direction: entry.direction === "asc" ? "desc" : "asc",
            }
          : entry,
      ),
    );
  };

  const handleGripPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    fromIndex: number,
  ) => {
    if (event.button !== 0 || dragCleanupRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    let current = [...displaySort];
    let from = fromIndex;
    let activated = false;
    let ghost: HTMLElement | null = null;
    let frozenSlots: DragSlot[] = [];
    const removeGhost = () => {
      ghost?.remove();
      ghost = null;
    };
    const activate = () => {
      activated = true;
      frozenSlots = current
        .map((entry) => rowRefs.current.get(entry.property))
        .filter((el): el is HTMLDivElement => Boolean(el))
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return { start: rect.top, size: rect.height };
        });
      const sourceRow = rowRefs.current.get(current[from]!.property);
      if (!sourceRow) return;
      const rect = sourceRow.getBoundingClientRect();
      ghost = sourceRow.cloneNode(true) as HTMLElement;
      ghost.removeAttribute("data-reflow-key");
      ghost.setAttribute("aria-hidden", "true");
      for (const el of ghost.querySelectorAll("[id]")) el.removeAttribute("id");
      ghost.setAttribute("inert", "");
      ghost.style.position = "fixed";
      ghost.style.left = rect.left + "px";
      ghost.style.top = rect.top + "px";
      ghost.style.width = rect.width + "px";
      ghost.style.height = rect.height + "px";
      ghost.style.margin = "0";
      ghost.style.pointerEvents = "none";
      ghost.style.zIndex = "80";
      ghost.style.background = "var(--sat-surface-3)";
      ghost.style.borderRadius = "var(--sat-radius-sm)";
      ghost.style.boxShadow = "0 4px 16px rgb(0 0 0 / 0.35)";
      document.body.appendChild(ghost);
    };
    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (!activated) {
        if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 4) return;
        activate();
      }
      if (ghost) {
        ghost.style.transform =
          "translate(" + (moveEvent.clientX - startX) + "px," + (moveEvent.clientY - startY) + "px)";
      }
      const targetIndex = targetIndexForSlots(frozenSlots, moveEvent.clientY, from);
      if (targetIndex !== from) {
        const ids = reorderIds(
          current.map((entry) => entry.property),
          from,
          targetIndex,
        );
        const byId = new Map(current.map((entry) => [entry.property, entry]));
        current = ids.map((id) => byId.get(id)!);
        setPreviewSort(current);
        commitSort(current);
        from = targetIndex;
      }
    };
    const cleanupDrag = () => {
      removeGhost();
      setPreviewSort(null);
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerup", cleanupDrag);
      document.removeEventListener("pointercancel", cleanupDrag);
      if (dragCleanupRef.current === cleanupDrag) dragCleanupRef.current = null;
    };
    document.addEventListener("pointermove", handlePointerMove);
    document.addEventListener("pointerup", cleanupDrag);
    document.addEventListener("pointercancel", cleanupDrag);
    dragCleanupRef.current = cleanupDrag;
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
      <PopoverContent align="end" className="p-0">
        <SearchablePicker
          className="py-1.5"
          options={pickerOptions.map((option) => {
            const active = activeSort.find((s) => s.property === option.id);
            return {
              ...option,
              trailing: active ? (
                <DirectionBadge direction={active.direction} />
              ) : undefined,
            };
          })}
          closeOnSelect={false}
          searchLabel="Sort properties"
          searchPlaceholder="Sort by…"
          listLabel="Sort properties"
          onSelect={(opt) => toggleSort(opt.id)}
          beforeList={
            displaySort.length > 0 ? (
              <div className="border-b border-[var(--sat-layout-border)] px-1.5 pb-1.5">
                <div className="px-2 pt-1 pb-0.5 sat-type-label font-medium text-[var(--sat-text-muted)]">
                  Sort order
                </div>
                <div ref={activeListRef} className="flex flex-col gap-0.5">
                  {displaySort.map((entry, index) => {
                    const label = labelFor(entry.property);
                    const icon = sortOptions.find(
                      (option) => option.id === entry.property,
                    )?.icon;
                    return (
                      <div
                        key={entry.property}
                        data-reflow-key={entry.property}
                        ref={(el) => {
                          if (el) rowRefs.current.set(entry.property, el);
                          else rowRefs.current.delete(entry.property);
                        }}
                        className="flex items-center gap-1.5 rounded-[5px] px-1 py-1"
                      >
                        <Button
                          type="button"
                          variant="ghost"
                          tabIndex={-1}
                          aria-label={"Reorder " + label}
                          onPointerDown={(event) =>
                            handleGripPointerDown(event, index)
                          }
                          className="h-7 w-5 shrink-0 cursor-grab px-0 text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)] active:cursor-grabbing"
                        >
                          <Icon name="grip-vertical" size={12} />
                        </Button>
                        <span className="grid size-4 shrink-0 place-items-center rounded-full bg-[var(--sat-accent-primary)] sat-type-micro text-[var(--sat-text-inverse)]">
                          {index + 1}
                        </span>
                        {icon && (
                          <Icon
                            name={icon}
                            size={14}
                            className="shrink-0 text-[var(--sat-text-muted)]"
                          />
                        )}
                        <span className="min-w-0 flex-1 truncate sat-type-compact text-[var(--sat-text-primary)]">
                          {label}
                        </span>
                        <DirectionPill
                          direction={entry.direction}
                          property={entry.property}
                          onToggle={() => toggleDirection(entry.property)}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={"Remove sort " + label}
                          onClick={() =>
                            commitSort(
                              displaySort.filter(
                                (s) => s.property !== entry.property,
                              ),
                            )
                          }
                        >
                          <Icon name="close" size={12} />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : undefined
          }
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

  const run = (change: ExtendedBaseConfigPatch) => {
    void patch(change).catch((err: unknown) =>
      onNotice(String(err)),
    );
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
      <PopoverContent align="end" className="p-0">
        <SearchablePicker
          className="py-1.5"
          options={catalogPickerOptions(result)}
          selectedId={group?.property}
          searchLabel="Group properties"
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
