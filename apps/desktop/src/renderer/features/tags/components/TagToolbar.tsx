import {
  IconArrowBackUp,
  IconArrowsSort,
  IconFold,
  IconFoldDown,
  IconListTree,
  IconSearch,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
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
  searchOpen: boolean;
  onToggleSearch: () => void;
  onUndo: () => void;
  canUndo: boolean;
}

/** Sort, nesting, expand, undo, search — the pane's one toolbar row. */
export function TagToolbar({
  sortOrder,
  onSortChange,
  showNested,
  onToggleNested,
  expandLabel,
  onToggleExpand,
  searchOpen,
  onToggleSearch,
  onUndo,
  canUndo,
}: TagToolbarProps) {
  return (
    <div className="flex items-center justify-center gap-1 px-3 pt-2 shrink-0">
      <DropdownMenu>
        <ToolbarIconButton
          label="Change sort order"
          render={
            <DropdownMenuTrigger
              render={
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Change sort order">
                  <IconArrowsSort size={16} stroke={1.5} />
                </Button>
              }
            />
          }
        />
        <DropdownMenuContent align="center" side="bottom">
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
        icon={<IconListTree size={16} stroke={1.5} />}
        active={showNested}
        onClick={onToggleNested}
      />
      <ToolbarIconButton
        label={expandLabel}
        icon={
          expandLabel === "Collapse all"
            ? <IconFold size={16} stroke={1.5} />
            : <IconFoldDown size={16} stroke={1.5} />
        }
        onClick={onToggleExpand}
      />
      <ToolbarIconButton
        label="Undo last tag operation"
        icon={<IconArrowBackUp size={16} stroke={1.5} />}
        onClick={onUndo}
        disabled={!canUndo}
      />
      <ToolbarIconButton
        label={searchOpen ? "Close tag search" : "Search tags"}
        icon={<IconSearch size={16} stroke={1.5} />}
        active={searchOpen}
        onClick={onToggleSearch}
      />
    </div>
  );
}
