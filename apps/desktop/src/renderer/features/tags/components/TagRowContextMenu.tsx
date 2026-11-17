import type { ReactNode } from "react";
import {
  IconListSearch,
  IconPencil,
  IconSearch,
  IconTag,
  IconTrash,
} from "@tabler/icons-react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@workspace/ui/components/ui/context-menu";

/** Preset colors reference theme tokens, so they follow the active theme. */
const TAG_COLOR_CHOICES = [
  { label: "Blue", value: "var(--sat-accent-blue)" },
  { label: "Green", value: "var(--sat-accent-green)" },
  { label: "Orange", value: "var(--sat-accent-orange)" },
  { label: "Purple", value: "var(--sat-accent-purple)" },
  { label: "Red", value: "var(--sat-accent-red)" },
  { label: "Yellow", value: "var(--sat-accent-yellow)" },
] as const;

interface TagRowContextMenuProps {
  canRename: boolean;
  pinned: boolean;
  onRename: () => void;
  onDelete: () => void;
  onColor: (color: string | null) => void;
  onTogglePinned: () => void;
  onBrowse: () => void;
  onSearch: () => void;
  children: ReactNode;
}

/** Row menu for one tag: rename, delete, browse, color, pin. */
export function TagRowContextMenu({
  canRename,
  pinned,
  onRename,
  onDelete,
  onColor,
  onTogglePinned,
  onBrowse,
  onSearch,
  children,
}: TagRowContextMenuProps) {
  return (
    <ContextMenu>
      <ContextMenuTrigger className="w-full block">{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-36 sat-type-compact bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)]">
        {canRename && (
          <ContextMenuItem
            onClick={onRename}
            className="flex items-center gap-2 sat-type-compact text-[var(--sat-text-primary)]"
          >
            <IconPencil size={13} />
            <span>Rename Tag</span>
          </ContextMenuItem>
        )}
        {canRename && (
          <ContextMenuItem
            onClick={onDelete}
            className="flex items-center gap-2 sat-type-compact text-[var(--sat-state-danger)] focus:text-[var(--sat-state-danger)]"
          >
            <IconTrash size={13} />
            <span>Delete Tag</span>
          </ContextMenuItem>
        )}
        <ContextMenuItem
          onClick={onBrowse}
          className="flex items-center gap-2 sat-type-compact text-[var(--sat-text-primary)]"
        >
          <IconListSearch size={13} />
          <span>Browse notes</span>
        </ContextMenuItem>
        <ContextMenuItem
          onClick={onSearch}
          className="flex items-center gap-2 sat-type-compact text-[var(--sat-text-primary)]"
        >
          <IconSearch size={13} />
          <span>Search notes</span>
        </ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger className="flex items-center gap-2 sat-type-compact text-[var(--sat-text-primary)]">
            <IconTag size={13} />
            <span>Tag Color</span>
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-36 sat-type-compact bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)]">
            {TAG_COLOR_CHOICES.map((choice) => (
              <ContextMenuItem
                key={choice.value}
                onClick={() => onColor(choice.value)}
                className="flex items-center gap-2 sat-type-compact text-[var(--sat-text-primary)]"
              >
                <span
                  className="size-3 shrink-0 rounded-full"
                  style={{ backgroundColor: choice.value }}
                />
                <span>{choice.label}</span>
              </ContextMenuItem>
            ))}
            <ContextMenuItem
              onClick={() => onColor(null)}
              className="sat-type-compact text-[var(--sat-text-muted)]"
            >
              Clear color
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuItem
          onClick={onTogglePinned}
          className="flex items-center gap-2 sat-type-compact text-[var(--sat-text-primary)]"
        >
          <IconTag size={13} />
          <span>{pinned ? "Unpin Tag" : "Pin Tag"}</span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
