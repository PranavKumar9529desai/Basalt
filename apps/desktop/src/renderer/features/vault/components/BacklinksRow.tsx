import { memo } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { stemOf } from "@workspace/ui";
import { cn } from "@workspace/ui/lib/utils";
import { FileIcon } from "@workspace/ui/components/file-tree";
import { Button } from "@workspace/ui/components/ui/button";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import type {
  BacklinksMentionRow,
  BacklinksNoteRow,
  BacklinksSectionRow,
  BacklinksUnlinkedRow,
} from "../lib/backlinkRows";
import type { BacklinkEntry, BacklinkMention } from "../types";

interface SectionRowProps {
  row: BacklinksSectionRow;
  onToggle: (sectionId: string) => void;
}

export const BacklinkSectionRow = memo(function BacklinkSectionRow({
  row,
  onToggle,
}: SectionRowProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      aria-expanded={!row.collapsed}
      aria-label={`${row.collapsed ? "Expand" : "Collapse"} ${row.label.toLowerCase()}`}
      onClick={() => onToggle(row.id)}
      className="h-6 w-full justify-start gap-1 rounded-[var(--sat-radius-sm)] px-1.5 sat-type-label font-medium text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
    >
      <Icon name="chevron-right"
        size={11}
        className={cn(
          "shrink-0 transition-transform duration-100",
          !row.collapsed && "rotate-90",
        )}
      />
      <span>{row.label}</span>
      {row.count !== null && (
        <span className="ml-auto sat-type-micro tabular-nums text-[var(--sat-text-faint)]">
          {row.count}
        </span>
      )}
    </Button>
  );
});

export const BacklinkNoteRow = memo(function BacklinkNoteRow({
  row,
  onOpen,
}: {
  row: BacklinksNoteRow;
  onOpen: (path: string) => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      onClick={() => onOpen(row.entry.path)}
      className="h-6 w-full justify-start gap-2 rounded-[var(--sat-radius-md)] px-1.5 sat-type-body font-normal text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]"
    >
      <FileIcon />
      <Tooltip>
        <TooltipTrigger
          render={
            <span className="min-w-0 flex-1 truncate text-left">
              {stemOf(row.entry.path)}
            </span>
          }
        />
        <TooltipContent side="bottom">{row.entry.path}</TooltipContent>
      </Tooltip>
      <span className="shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
        {row.entry.mentions.length}
      </span>
    </Button>
  );
});

export const BacklinkMentionRow = memo(function BacklinkMentionRow({
  row,
  onOpen,
}: {
  row: BacklinksMentionRow;
  onOpen: (path: string, line: number) => void;
}) {
  return (
    <div className="flex h-full items-center pl-3">
      <div className="flex h-6 w-full items-center border-l border-[var(--sat-layout-border)] pl-2">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => onOpen(row.entry.path, row.mention.line)}
          className="h-6 w-full justify-start gap-2 rounded-[var(--sat-radius-sm)] px-1 sat-type-body font-normal text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
        >
          <span className="w-7 shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-faint)]">
            L{row.mention.line}
          </span>
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="min-w-0 flex-1 truncate text-left">
                  {row.mention.excerpt}
                </span>
              }
            />
            <TooltipContent side="bottom">
              {row.entry.name} · line {row.mention.line}
            </TooltipContent>
          </Tooltip>
        </Button>
      </div>
    </div>
  );
});

export const BacklinkHintRow = memo(function BacklinkHintRow() {
  return (
    <div className="flex h-full items-center pl-3">
      <p className="flex h-6 w-full items-center border-l border-[var(--sat-layout-border)] pl-3 sat-type-label italic text-[var(--sat-text-muted)]">
        Linked in frontmatter
      </p>
    </div>
  );
});

export const BacklinkUnlinkedRow = memo(function BacklinkUnlinkedRow({
  row,
  onOpen,
  onLink,
  linking,
}: {
  row: BacklinksUnlinkedRow;
  onOpen: (path: string, line: number) => void;
  onLink: (entry: BacklinkEntry, mention: BacklinkMention) => void;
  linking: boolean;
}) {
  return (
    <div className="flex h-full items-center gap-1 pl-3">
      <div className="flex h-6 min-w-0 flex-1 items-center border-l border-[var(--sat-layout-border)] pl-2">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => onOpen(row.entry.path, row.mention.line)}
          className="h-6 min-w-0 flex-1 justify-start gap-2 rounded-[var(--sat-radius-sm)] px-1 sat-type-body font-normal text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
        >
          <span className="w-7 shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-faint)]">
            L{row.mention.line}
          </span>
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="min-w-0 flex-1 truncate text-left">
                  {row.mention.excerpt}
                </span>
              }
            />
            <TooltipContent side="bottom">
              {row.entry.name} · line {row.mention.line}
            </TooltipContent>
          </Tooltip>
        </Button>
      </div>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={!row.mention.matchText || linking}
              aria-label={`Link mention in ${row.entry.name}`}
              onClick={() => onLink(row.entry, row.mention)}
              className="size-6 shrink-0 text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-accent-primary)]"
            >
              {linking ? (
                <Spinner
                  size="sm"
                  className="border-[var(--sat-text-muted)] border-t-[var(--sat-accent-primary)]"
                />
              ) : (
                <Icon name="link-plus" size={13} />
              )}
            </Button>
          }
        />
        <TooltipContent side="bottom">Link mention</TooltipContent>
      </Tooltip>
    </div>
  );
});
