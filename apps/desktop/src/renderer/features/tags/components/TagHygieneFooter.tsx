import { Button } from "@workspace/ui/components/ui/button";
import { Toggle } from "@workspace/ui/components/ui/toggle";
import { cn } from "@workspace/ui/lib/utils";

interface TagHygieneFooterProps {
  untaggedCount: number;
  singletonsCount: number;
  totalTagsCount: number;
  singletonOnly: boolean;
  onOpenUntagged: () => void;
  onToggleSingletonOnly: () => void;
}

/** Bottom hygiene bar showing untagged notes, singletons toggle, and total tags. */
export function TagHygieneFooter({
  untaggedCount,
  singletonsCount,
  totalTagsCount,
  singletonOnly,
  onOpenUntagged,
  onToggleSingletonOnly,
}: TagHygieneFooterProps) {
  return (
    <div className="flex shrink-0 items-center gap-2 px-2.5 pb-1 pt-1 mb-[calc(var(--sat-chrome-status-bar-height)+4px)] sat-type-label text-[var(--sat-text-faint)]">
      {untaggedCount > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onOpenUntagged}
          className="h-5 gap-1 rounded-[var(--sat-radius-sm)] px-0.5 sat-type-label font-normal text-[var(--sat-text-faint)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
        >
          Untagged
          <span className="tabular-nums text-[var(--sat-text-muted)]">
            {untaggedCount}
          </span>
        </Button>
      )}
      {untaggedCount > 0 && singletonsCount > 0 && (
        <span aria-hidden="true">·</span>
      )}
      {singletonsCount > 0 && (
        <Toggle
          size="xs"
          pressed={singletonOnly}
          aria-label="Used once"
          onPressedChange={onToggleSingletonOnly}
          className={cn(
            "h-5 gap-1 rounded-[var(--sat-radius-sm)] border-transparent bg-transparent px-0.5 sat-type-label font-normal hover:bg-transparent data-[pressed]:border-transparent data-[pressed]:bg-transparent",
            singletonOnly
              ? "text-[var(--sat-accent-primary)] hover:text-[var(--sat-accent-primary)] data-[pressed]:text-[var(--sat-accent-primary)]"
              : "text-[var(--sat-text-faint)] hover:text-[var(--sat-text-primary)]",
          )}
        >
          Used once
          <span className="tabular-nums text-[var(--sat-text-muted)]">
            {singletonsCount}
          </span>
        </Toggle>
      )}
      <span className="ml-auto tabular-nums text-[var(--sat-text-muted)]">
        {totalTagsCount} tags
      </span>
    </div>
  );
}
