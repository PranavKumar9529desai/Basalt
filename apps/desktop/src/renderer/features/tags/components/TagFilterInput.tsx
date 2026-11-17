import { IconSearch, IconX } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";

interface TagFilterInputProps {
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
}

/** In-pane tag filter. Basalt addition; Obsidian's pane has none. */
export function TagFilterInput({ value, onChange, onClear }: TagFilterInputProps) {
  return (
    <div className="px-3 pt-3 pb-1 shrink-0">
      <div className="relative flex items-center">
        <IconSearch
          size={12}
          className="pointer-events-none absolute left-2 text-[var(--sat-text-muted)]"
        />
        <Input
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Search tags…"
          aria-label="Search tags"
          className="h-7 w-full rounded bg-[var(--sat-surface-1)] pl-6 pr-6 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] border border-[var(--sat-layout-border)] focus:outline-hidden focus:border-[var(--sat-accent-primary)]"
        />
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClear}
            aria-label="Clear filter"
            className="absolute right-1 size-5 rounded-full text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]"
          >
            <IconX size={11} />
          </Button>
        )}
      </div>
    </div>
  );
}
