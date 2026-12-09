import { Button } from "@workspace/ui/components/ui/button";

const SOURCE_OPTIONS = [
  { value: "files", label: "Files" },
  { value: "tasks", label: "Tasks" },
] as const;

export interface BaseSourcePickerProps {
  source: string;
  onSelect: (source: "files" | "tasks") => void;
}

/** Base-level row-source segmented control (Files | Tasks). */
export function BaseSourcePicker({ source, onSelect }: BaseSourcePickerProps) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <span className="shrink-0 whitespace-nowrap sat-type-compact text-[var(--sat-text-secondary)]">
        Source
      </span>
      <div className="inline-flex items-center gap-0.5 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-0.5">
        {SOURCE_OPTIONS.map((opt) => {
          const active = source === opt.value;
          return (
            <Button
              key={opt.value}
              type="button"
              variant={active ? "secondary" : "ghost"}
              size="xs"
              aria-pressed={active}
              className="h-6 px-2"
              onClick={() => onSelect(opt.value)}
            >
              {opt.label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
