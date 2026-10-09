import { Switch } from "@workspace/ui/components/ui/switch";
import { cn } from "@workspace/ui/lib/utils";

export interface SettingToggleProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * SettingToggle — accessible boolean switch (ADR-030 §3 (Visual Primitives & Obsidian Layout Parity) / spec §4.1).
 * Accent track when checked, sliding white thumb. Sized to Obsidian's
 * in-modal toggle (40px); the shared Switch default (36px) stays for
 * compact contexts like graph controls.
 */
export function SettingToggle({
  checked,
  onCheckedChange,
  disabled,
  className,
}: SettingToggleProps) {
  return (
    <Switch.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      className={cn("h-5 w-10", className)}
    >
      <Switch.Thumb className="data-[checked]:translate-x-[22px]" />
    </Switch.Root>
  );
}
