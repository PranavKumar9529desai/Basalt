import { Icon } from "@workspace/ui/components/icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/ui/select";
import { cn } from "@workspace/ui/lib/utils";
import type { SettingOption } from "../../types";

export interface SettingDropdownProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SettingOption[];
  disabled?: boolean;
  className?: string;
}

/**
 * SettingDropdown — enumerated-choice select (ADR-030 §3 (Visual Primitives & Obsidian Layout Parity) / spec §4.2).
 * Styled with --sat tokens; right chevron; checkmark on the selected item.
 */
export function SettingDropdown({
  value,
  onValueChange,
  options,
  disabled,
  className,
}: SettingDropdownProps) {
  return (
    <Select
      value={value}
      onValueChange={onValueChange}
      items={options}
      disabled={disabled}
    >
      <SelectTrigger className={cn("min-w-[140px]", className)}>
        <SelectValue />
        <Icon
          name="chevron-down"
          size={12}
          className="shrink-0 text-[var(--sat-text-muted)]"
        />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            <SelectItemText>{option.label}</SelectItemText>
            <SelectItemIndicator>
              <Icon name="check" size={12} className="shrink-0" />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
