import { Icon } from "@workspace/ui/components/icons";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import type { TagTreeSortOrder } from "../lib/tagTree";

interface TagToolbarProps {
  sortOrder: TagTreeSortOrder;
  onSortChange: (order: TagTreeSortOrder) => void;
  showNested: boolean;
  onToggleNested: () => void;
  expandLabel: "Collapse all" | "Expand all";
  onToggleExpand: () => void;
  onUndo: () => void;
  canUndo: boolean;
  searchOpen: boolean;
  hasFilter: boolean;
  onToggleSearch: () => void;
}

/** Sort, nesting, expand, undo, search — the pane header's action cluster. */
export function TagToolbar({
  sortOrder,
  onSortChange,
  showNested,
  onToggleNested,
  expandLabel,
  onToggleExpand,
  onUndo,
  canUndo,
  searchOpen,
  hasFilter,
  onToggleSearch,
}: TagToolbarProps) {
  return (
    <div className="flex items-center gap-0.5">
      <DropdownMenu>
        <ToolbarIconButton
          label="Change sort order"
          size="icon"
          className="size-6"
          icon={<Icon name="arrows-sort" size={14} stroke={1.5} />}
          composeTrigger={(trigger) => (
            <DropdownMenuTrigger render={trigger} />
          )}
        />
        <DropdownMenuContent align="end" side="bottom">
          <DropdownMenuRadioGroup
            value={sortOrder}
            onValueChange={(value) => onSortChange(value as TagTreeSortOrder)}
          >
            <DropdownMenuRadioItem value="count-desc">Count (high to low)</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="count-asc">Count (low to high)</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="name-asc">Name (A to Z)</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="name-desc">Name (Z to A)</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <ToolbarIconButton
        label={showNested ? "Hide nested tags" : "Show nested tags"}
        ariaLabel="Toggle nested tags"
        size="icon"
        className="size-6"
        icon={<Icon name="list-tree" size={14} stroke={1.5} />}
        active={showNested}
        pressed={showNested}
        onClick={onToggleNested}
      />
      <ToolbarIconButton
        label={expandLabel}
        size="icon"
        className="size-6"
        icon={
          expandLabel === "Collapse all"
            ? <Icon name="fold" size={14} stroke={1.5} />
            : <Icon name="fold-down" size={14} stroke={1.5} />
        }
        onClick={onToggleExpand}
      />
      <ToolbarIconButton
        label="Undo last tag operation"
        size="icon"
        className="size-6"
        icon={<Icon name="arrow-back-up" size={14} stroke={1.5} />}
        onClick={onUndo}
        disabled={!canUndo}
      />
      <ToolbarIconButton
        label={searchOpen ? "Hide tag filter" : "Filter tags"}
        ariaLabel="Toggle tag filter"
        size="icon"
        className="size-6"
        icon={<Icon name="search" size={14} stroke={1.5} />}
        active={searchOpen || hasFilter}
        pressed={searchOpen}
        onClick={onToggleSearch}
      />
    </div>
  );
}
