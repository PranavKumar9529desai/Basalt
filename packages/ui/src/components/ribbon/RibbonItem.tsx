import { cn } from "@workspace/ui/lib/utils";
import type { FC, ReactNode } from "react";
import { ToolbarIconButton } from "../toolbar-icon-button";

export interface RibbonItemData {
  id: string;
  icon: ReactNode;
  label: string;
  badge?: number | boolean;
  /** Optional per-item click handler, invoked with the item's id. */
  onClick?: (id: string) => void;
}

export interface RibbonItemProps extends RibbonItemData {
  isActive: boolean;
}

export const RibbonItem: FC<RibbonItemProps> = ({
  id,
  icon,
  label,
  isActive,
  onClick,
  badge,
}) => {
  return (
    <ToolbarIconButton
      label={label}
      variant="sat-ghost"
      tooltipSide="right"
      tooltipSideOffset={8}
      active={isActive}
      aria-current={isActive ? "true" : undefined}
      onClick={() => onClick?.(id)}
      className={cn(
        "basalt-no-drag-region relative mx-auto flex h-6 w-7 items-center justify-center rounded-[var(--sat-radius-sm,4px)]",
        isActive
          ? "text-[var(--sat-text-primary)]"
          : "hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-muted)]",
      )}
      icon={
        <>
          {icon}
          {badge !== undefined && (
            <div className="absolute top-1.5 right-1.5 flex h-3 min-w-[12px] items-center justify-center rounded-full bg-[var(--sat-accent-primary)] px-0.5 sat-type-micro font-bold text-[var(--sat-text-inverse)]">
              {typeof badge === "number" ? badge : ""}
            </div>
          )}
        </>
      }
    />
  );
};
