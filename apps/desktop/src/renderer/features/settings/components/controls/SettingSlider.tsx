import { Slider } from "@workspace/ui/components/ui/slider";
import { cn } from "@workspace/ui/lib/utils";
import { useSettingItemLabel } from "../layout/SettingItem";

export interface SettingSliderProps {
  value: number;
  onValueChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  /** Suffix for the numeric readout, e.g. "%" or "px". */
  unit?: string;
  disabled?: boolean;
  className?: string;
  /** Accessible name when not inside a SettingItem (which supplies it). */
  "aria-label"?: string;
  "aria-labelledby"?: string;
}

/**
 * SettingSlider — range slider with numeric readout (ADR-030 §3 (Visual Primitives & Obsidian Layout Parity) /
 * spec §4.5). Value updates live; commit (persist) fires on release.
 */
export function SettingSlider({
  value,
  onValueChange,
  min,
  max,
  step = 1,
  unit = "",
  disabled,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: SettingSliderProps) {
  const itemLabelledBy = useSettingItemLabel();
  return (
    <div
      className={cn(
        "flex items-center gap-3 w-[160px]",
        disabled && "opacity-50 pointer-events-none",
        className,
      )}
    >
      <Slider.Root
        value={[value]}
        onValueChange={([next]) => {
          if (next !== undefined) onValueChange(next);
        }}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        className="flex-1"
      >
        <Slider.Control>
          <Slider.Track>
            <Slider.Indicator />
            <Slider.Thumb
              aria-label={ariaLabel}
              aria-labelledby={ariaLabelledBy ?? itemLabelledBy}
            />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>
      <span className="w-8 text-right sat-type-compact font-mono text-[var(--sat-text-muted)] shrink-0">
        {value}
        {unit}
      </span>
    </div>
  );
}
