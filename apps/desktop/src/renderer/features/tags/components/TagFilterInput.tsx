import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";

interface TagFilterInputProps {
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
}

/**
 * Always-visible filter row. A toggle would hide the pane's only cheap
 * narrowing affordance behind a click; the field costs one 28px row.
 */
export function TagFilterInput({ value, onChange, onClear }: TagFilterInputProps) {
  return (
    <div className="relative flex items-center">
      <Icon name="search"
        size={12}
        className="pointer-events-none absolute left-2 text-[var(--sat-text-muted)]"
      />
      <Input
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Filter tags…"
        aria-label="Filter tags"
        className="h-7 w-full rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] py-0 pl-6 pr-6 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus:border-[var(--sat-accent-primary)] focus:outline-hidden"
      />
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClear}
          aria-label="Clear filter"
          className="absolute right-1 size-5 rounded-full text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
        >
          <Icon name="x" size={11} />
        </Button>
      )}
    </div>
  );
}
