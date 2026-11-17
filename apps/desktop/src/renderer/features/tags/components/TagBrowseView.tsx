import { IconArrowLeft, IconHash } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { TagNotesList } from "./TagNotesList";

interface TagBrowseViewProps {
  /** Open tag key; `null` is the untagged scope. */
  tag: string | null;
  notes: string[];
  onBack: () => void;
  onOpenScope: (tag: string) => void;
  onOpen: (path: string) => void;
}

/** One tag scope: breadcrumb header plus the notes behind it. */
export function TagBrowseView({
  tag,
  notes,
  onBack,
  onOpenScope,
  onOpen,
}: TagBrowseViewProps) {
  const segments = tag ? tag.split("/") : [];
  return (
    <div className="flex flex-col h-full bg-[var(--sat-surface-2)] overflow-hidden">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-[var(--sat-layout-border)] px-1.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Back to tags"
          onClick={onBack}
          className="size-6 shrink-0 rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
        >
          <IconArrowLeft size={14} stroke={1.75} />
        </Button>
        <nav
          aria-label="Tag path"
          className="flex min-w-0 flex-1 items-center gap-0.5 sat-type-compact"
        >
          <IconHash
            size={11}
            stroke={2}
            className="mr-0.5 shrink-0 text-[var(--sat-accent-primary-muted)]"
          />
          {tag === null ? (
            <span className="truncate text-[var(--sat-text-primary)]">Untagged</span>
          ) : (
            segments.map((segment, index) => {
              const path = segments.slice(0, index + 1).join("/");
              const isLast = index === segments.length - 1;
              return (
                <span key={path} className="flex min-w-0 items-center">
                  {index > 0 && (
                    <span className="px-0.5 text-[var(--sat-text-faint)]">/</span>
                  )}
                  {isLast ? (
                    <span className="truncate text-[var(--sat-text-primary)]">
                      {segment}
                    </span>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onOpenScope(path)}
                      className="h-5 min-w-0 rounded-[var(--sat-radius-sm)] px-0.5 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
                    >
                      <span className="truncate">{segment}</span>
                    </Button>
                  )}
                </span>
              );
            })
          )}
        </nav>
        <span className="shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
          {notes.length}
        </span>
      </div>
      <TagNotesList notes={notes} onOpen={onOpen} />
    </div>
  );
}
