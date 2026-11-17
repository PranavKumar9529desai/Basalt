import { IconArrowLeft } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { TagNotesList } from "./TagNotesList";

interface TagBrowseViewProps {
  label: string;
  notes: string[];
  onBack: () => void;
  onOpen: (path: string) => void;
}

/** Notes scope of the Tags pane: one tag (or untagged) as a note list. */
export function TagBrowseView({ label, notes, onBack, onOpen }: TagBrowseViewProps) {
  return (
    <div className="flex flex-col h-full bg-[var(--sat-surface-2)] overflow-hidden">
      <div className="flex items-center gap-1 px-2 pt-2 pb-1 shrink-0">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Back to tags"
          onClick={onBack}
        >
          <IconArrowLeft size={14} stroke={1.5} />
        </Button>
        <span className="min-w-0 truncate sat-type-compact text-[var(--sat-text-secondary)]">
          {label}
        </span>
      </div>
      <TagNotesList label="" notes={notes} onOpen={onOpen} />
    </div>
  );
}
