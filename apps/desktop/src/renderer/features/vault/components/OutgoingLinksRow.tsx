import {
  IconFilePlus,
  IconFileUnknown,
  IconHeading,
  IconLayoutList,
  IconLink,
  IconLinkPlus,
  IconChevronRight,
} from "@tabler/icons-react";
import { stemOf } from "@workspace/ui";
import { cn } from "@workspace/ui/lib/utils";
import { Button } from "@workspace/ui/components/ui/button";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import type {
  OutgoingLinkRow,
  OutgoingMatchRow,
  OutgoingSectionRow,
} from "../lib/outgoingRows";
import type { OutgoingLinkEntry } from "../types";

interface SectionRowProps {
  row: OutgoingSectionRow;
  onToggle: () => void;
}

export function OutgoingSectionHeaderRow({ row, onToggle }: SectionRowProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      aria-expanded={!row.collapsed}
      aria-label={`${row.collapsed ? "Expand" : "Collapse"} ${row.label.toLowerCase()}`}
      onClick={onToggle}
      className="h-6 w-full justify-start gap-1 rounded-[var(--sat-radius-sm)] px-1.5 sat-type-label font-medium text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
    >
      <IconChevronRight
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
}

/** Row glyph mirrors Obsidian: link / heading / block / missing anchor /
 *  unresolved ("Not created yet"). */
function LinkGlyph({ entry }: { entry: OutgoingLinkEntry }) {
  const className = "shrink-0 text-[var(--sat-text-muted)]";
  if (entry.resolvedPath === null) {
    return <IconFilePlus size={14} className={className} />;
  }
  switch (entry.subpathKind) {
    case "heading":
      return <IconHeading size={14} className={className} />;
    case "block":
      return <IconLayoutList size={14} className={className} />;
    case "missing":
      return <IconFileUnknown size={14} className={className} />;
    default:
      return <IconLink size={14} className={className} />;
  }
}

export function OutgoingLinkRowView({
  row,
  onOpen,
}: {
  row: OutgoingLinkRow;
  onOpen: () => void;
}) {
  const entry = row.entry;
  const unresolved = entry.resolvedPath === null;
  const tooltip = unresolved ? "Not created yet" : (entry.resolvedPath ?? entry.display);

  const body = (
    <>
      <LinkGlyph entry={entry} />
      <div className="flex min-w-0 flex-1 flex-col text-left">
        <span className="min-w-0 truncate sat-type-body text-[var(--sat-text-primary)]">
          {entry.display}
        </span>
        {entry.subtext && (
          <span className="min-w-0 truncate sat-type-micro text-[var(--sat-text-faint)]">
            {entry.subtext}
          </span>
        )}
      </div>
    </>
  );

  if (unresolved) {
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <div className="flex h-full w-full cursor-default items-center gap-2 rounded-[var(--sat-radius-md)] px-1.5">
              {body}
            </div>
          }
        />
        <TooltipContent side="bottom">{tooltip}</TooltipContent>
      </Tooltip>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onOpen}
            className="h-full w-full justify-start gap-2 rounded-[var(--sat-radius-md)] px-1.5 font-normal hover:bg-[var(--sat-surface-3)]"
          >
            {body}
          </Button>
        }
      />
      <TooltipContent side="bottom">{tooltip}</TooltipContent>
    </Tooltip>
  );
}

export function OutgoingMatchRowView({
  row,
  onOpen,
  onLink,
  linking,
}: {
  row: OutgoingMatchRow;
  onOpen: () => void;
  onLink: (file: string) => void;
  linking: ReadonlySet<string>;
}) {
  const { match } = row;
  return (
    <div className="flex h-full items-center gap-1 pl-3">
      <div className="flex h-full min-w-0 flex-1 items-center border-l border-[var(--sat-layout-border)] pl-2">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={onOpen}
          className="h-6 min-w-0 flex-1 justify-start gap-2 rounded-[var(--sat-radius-sm)] px-1 sat-type-body font-normal text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
        >
          <span className="w-7 shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-faint)]">
            L{match.line}
          </span>
          <span className="min-w-0 flex-1 truncate text-left">{match.excerpt}</span>
        </Button>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {match.files.map((file) => {
          const busy = linking.has(file);
          return (
            <Tooltip key={file}>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={busy}
                    aria-label={`Create link to ${stemOf(file)}`}
                    onClick={() => onLink(file)}
                    className="h-6 max-w-28 gap-1 rounded-[var(--sat-radius-sm)] px-1 sat-type-micro font-normal text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-accent-primary)]"
                  >
                    {busy ? (
                      <Spinner
                        size="sm"
                        className="border-[var(--sat-text-muted)] border-t-[var(--sat-accent-primary)]"
                      />
                    ) : (
                      <IconLinkPlus size={12} />
                    )}
                    <span className="truncate">{stemOf(file)}</span>
                  </Button>
                }
              />
              <TooltipContent side="bottom">{`${file} · Create link`}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}
