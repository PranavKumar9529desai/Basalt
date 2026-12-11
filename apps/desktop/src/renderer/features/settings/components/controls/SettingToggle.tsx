import { Switch } from "@workspace/ui/components/ui/switch";
import { useSettingItemLabel } from "../layout/SettingItem";

export interface SettingToggleProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  /** Accessible name when not inside a SettingItem (which supplies it). */
  "aria-label"?: string;
  "aria-labelledby"?: string;
}

/**
 * SettingToggle — accessible boolean switch (ADR-030 §3 (Visual Primitives & Obsidian Layout Parity) / spec §4.1).
 * Accent track when checked, sliding thumb. Uses the adapter's convenience
 * form (no explicit Thumb) so the shared geometry is the single source.
 */
export function SettingToggle({
  checked,
  onCheckedChange,
  disabled,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: SettingToggleProps) {
  const itemLabelledBy = useSettingItemLabel();
  return (
    <Switch.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy ?? itemLabelledBy}
      className={className}
    />
  );
}
