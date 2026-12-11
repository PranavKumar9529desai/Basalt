import { memo } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { cn } from "@workspace/ui/lib/utils";
import { Button } from "@workspace/ui/components/ui/button";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { highlightSegments } from "../lib/highlight";
import type {
  OutgoingLinkRow,
  OutgoingMatchRow,
  OutgoingSectionRow,
} from "../lib/outgoingRows";
import type { OutgoingLinkEntry, OutgoingUnlinkedMatch } from "../types";

interface SectionRowProps {
  row: OutgoingSectionRow;
  onToggle: (sectionId: string) => void;
}

export const OutgoingSectionHeaderRow = memo(function OutgoingSectionHeaderRow({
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
      <Icon
        name="chevron-right"
        size={12}
        className={cn(
          "shrink-0 transition-transform duration-100",
          !row.collapsed && "rotate-90",
        )}
      />
      <span>{row.label}</span>
      {row.count !== null && (
        <span className="ml-auto shrink-0 rounded-full bg-[var(--sat-surface-3)] px-1.5 sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
          {row.count}
        </span>
      )}
    </Button>
  );
});

/** Row glyph mirrors Obsidian: link / heading / block / missing anchor /
 *  unresolved ("Not created yet"). */
function LinkGlyph({ entry }: { entry: OutgoingLinkEntry }) {
  const className = "shrink-0 text-[var(--sat-text-muted)]";
  if (entry.resolvedPath === null) {
    return <Icon name="file-plus" size={14} className={className} />;
  }
  switch (entry.subpathKind) {
    case "heading":
      return <Icon name="heading" size={14} className={className} />;
    case "block":
      return <Icon name="layout-list" size={14} className={className} />;
    case "missing":
      return <Icon name="file-unknown" size={14} className={className} />;
    default:
      return <Icon name="link" size={14} className={className} />;
  }
}

function linkAccessibleName(row: OutgoingLinkRow): string {
  const entry = row.entry;
  return [
    entry.display,
    row.kindLabel,
    row.folderSubtext,
    row.missingAnchor ? "heading not found" : null,
    row.unresolved ? "(not created yet)" : null,
  ]
    .filter(Boolean)
    .join(", ");
}

export const OutgoingLinkRowView = memo(function OutgoingLinkRowView({
  row,
  onOpen,
}: {
  row: OutgoingLinkRow;
  onOpen: (entry: OutgoingLinkEntry) => void | Promise<boolean>;
}) {
  const entry = row.entry;
  const body = (
    <>
      <LinkGlyph entry={entry} />
      <span className="min-w-0 flex-1 truncate text-left sat-type-body text-[var(--sat-text-primary)]">
        {entry.display}
      </span>
      {row.kindLabel && (
        <span className="shrink-0 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-1 sat-type-micro text-[var(--sat-text-muted)]">
          {row.kindLabel}
        </span>
      )}
      {row.folderSubtext && (
        <span className="min-w-0 truncate sat-type-micro text-[var(--sat-text-faint)]">
          {row.folderSubtext}
        </span>
      )}
      {row.missingAnchor && (
        <span className="shrink-0 sat-type-micro text-[var(--sat-text-muted)]">
          Heading not found
        </span>
      )}
      {row.unresolved && (
        <span className="shrink-0 sat-type-micro text-[var(--sat-text-muted)]">
          Not created yet
        </span>
      )}
    </>
  );

  const button = (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      aria-label={linkAccessibleName(row)}
      onClick={() => onOpen(entry)}
      className="h-full w-full justify-start gap-2 rounded-[var(--sat-radius-md)] px-1.5 font-normal hover:bg-[var(--sat-surface-3)]"
    >
      {body}
    </Button>
  );

  if (row.unresolved) return button;

  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent side="bottom">
        {entry.resolvedPath ?? entry.display}
      </TooltipContent>
    </Tooltip>
  );
});

export const OutgoingMatchRowView = memo(function OutgoingMatchRowView({
  row,
  onOpen,
  onLink,
  linking,
}: {
  row: OutgoingMatchRow;
  onOpen: (match: OutgoingUnlinkedMatch) => void;
  onLink: (match: OutgoingUnlinkedMatch, file: string) => void;
  linking: ReadonlySet<string>;
}) {
  const { match } = row;
  return (
    <div className="flex h-full flex-col justify-center gap-0.5 pl-3 pr-1">
      <div className="flex min-w-0 items-center border-l border-[var(--sat-layout-border)] pl-2">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label={`${match.excerpt} · line ${match.line}`}
          onClick={() => onOpen(match)}
          className="h-5 min-w-0 flex-1 justify-start gap-2 rounded-[var(--sat-radius-sm)] px-1 sat-type-body font-normal text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
        >
          <span className="min-w-0 flex-1 truncate text-left">
            {highlightSegments(match.excerpt, match.matchText).map(
              (segment, index) =>
                segment.match ? (
                  <span
                    key={index}
                    className="text-[var(--sat-accent-primary)]"
                  >
                    {segment.text}
                  </span>
                ) : (
                  <span key={index}>{segment.text}</span>
                ),
            )}
          </span>
          <span className="shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-faint)]">
            L{match.line}
          </span>
        </Button>
      </div>
      <div
        className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden pl-9"
        data-testid="outgoing-match-chips"
      >
        {match.files.map((file) => {
          const busy = linking.has(
            `${file}:${match.line}:${match.startColumn}`,
          );
          return (
            <Button
              key={file}
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy}
              aria-label={`Create link to ${file}`}
              onClick={() => onLink(match, file)}
              className="h-5 min-w-0 max-w-full gap-1 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-1.5 sat-type-micro font-normal text-[var(--sat-text-muted)] hover:text-[var(--sat-accent-primary)]"
            >
              {busy ? (
                <Spinner
                  size="sm"
                  className="border-[var(--sat-text-muted)] border-t-[var(--sat-accent-primary)]"
                />
              ) : (
                <Icon name="link-plus" size={11} className="shrink-0" />
              )}
              <span className="min-w-0 truncate" title={file}>
                {file}
              </span>
            </Button>
          );
        })}
      </div>
    </div>
  );
});
