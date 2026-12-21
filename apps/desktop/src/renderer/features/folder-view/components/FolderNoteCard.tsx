import { memo, type MouseEvent as ReactMouseEvent } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { Button, UnstyledButton } from "@workspace/ui/components/ui/button";
import { cn } from "@workspace/ui/lib/utils";
import { previewVersionFor } from "../lib/previewCache";
import type { FolderViewEntry } from "../types";
import { NotePreview } from "./NotePreview";

export interface FolderNoteCardProps {
  entry: FolderViewEntry;
  cardWidth: number;
  onOpen: (path: string, event?: ReactMouseEvent) => void;
  onOpenMenu: (entry: FolderViewEntry, anchor: HTMLElement) => void;
  tabIndex?: number;
}

export const FolderNoteCard = memo(function FolderNoteCard({
  entry,
  cardWidth,
  onOpen,
  onOpenMenu,
  tabIndex,
}: FolderNoteCardProps) {
  const label = entry.name || entry.path;
  return (
    <div
      data-note-card={entry.path}
      className="group relative flex h-full w-full flex-col overflow-hidden rounded-[var(--sat-radius-xl)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] transition-[transform,border-color,box-shadow] duration-150 ease-out hover:-translate-y-0.5 hover:border-[color-mix(in_oklch,var(--sat-text-muted)_45%,var(--sat-layout-border))] hover:shadow-[var(--sat-shadow-md)] motion-reduce:transition-none"
      style={{ aspectRatio: "5 / 6" }}
    >
      <UnstyledButton
        data-card-surface="true"
        tabIndex={tabIndex}
        aria-label={label}
        className="relative flex h-full w-full flex-col p-0 text-left font-normal focus-visible:ring-1 focus-visible:ring-[color-mix(in_oklch,var(--sat-text-muted)_45%,transparent)]"
        onClick={(event) => onOpen(entry.path, event)}
        onAuxClick={(event) => {
          if (event.button === 1) onOpen(entry.path, event);
        }}
      >
        <div className="relative min-h-0 flex-1 overflow-hidden bg-[var(--sat-surface-3)]">
          <NotePreview
            path={entry.path}
            mtime={previewVersionFor(entry)}
            cardWidth={cardWidth}
            align="top"
          />
          {entry.kind === "asset" && (
            <span className="absolute right-2 top-2 rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1.5 py-0.5 sat-type-micro uppercase text-[var(--sat-text-muted)]">
              {entry.extension ?? "file"}
            </span>
          )}
        </div>
        <div className={cn("flex shrink-0 items-center gap-1.5 px-3 py-2")}>
          <Icon
            name={entry.kind === "asset" ? "paperclip" : "file-text"}
            size={13}
            className="shrink-0 text-[var(--sat-text-muted)]"
          />
          <span className="line-clamp-1 sat-type-compact font-medium text-[var(--sat-text-primary)]">
            {label}
          </span>
        </div>
      </UnstyledButton>
      <div className="absolute bottom-2 right-2 z-40 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          data-entry-menu-trigger="true"
          aria-label={`Actions for ${label}`}
          className="size-6 rounded-full border border-[var(--sat-layout-border)] bg-[color-mix(in_oklch,var(--sat-editor-popover-bg)_92%,transparent)] text-[var(--sat-text-muted)] shadow-[var(--sat-shadow-md)] backdrop-blur-sm hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
          onClick={(event) => {
            event.stopPropagation();
            onOpenMenu(entry, event.currentTarget);
          }}
        >
          <Icon name="dots" className="size-3.5" />
        </Button>
      </div>
    </div>
  );
});
