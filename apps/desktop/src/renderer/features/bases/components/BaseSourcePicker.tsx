import {
  SegmentedControl,
  SegmentedControlItem,
} from "@workspace/ui/components/ui/segmented-control";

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
      <SegmentedControl
        name="base-source"
        aria-label="Source"
        value={source}
        onValueChange={(next) => onSelect(next as "files" | "tasks")}
        className="rounded-[var(--sat-radius-sm)]"
      >
        {SOURCE_OPTIONS.map((opt) => (
          <SegmentedControlItem key={opt.value} value={opt.value}>
            {opt.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}
