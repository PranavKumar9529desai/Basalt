import { Button } from "@workspace/ui/components/ui/button";
import { cn } from "@workspace/ui/lib/utils";
import type { FC, ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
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
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="sat-ghost"
            size="icon-sm"
            aria-label={label}
            onClick={() => onClick?.(id)}
            className={cn(
              "relative mx-auto flex h-6 w-7 items-center justify-center rounded-[var(--sat-radius-sm,4px)] hover:bg-[var(--sat-surface-3)]",
              isActive
                ? "text-[var(--sat-text-primary)]"
                : "text-[var(--sat-text-muted)]",
            )}
          />
        }
      >
        {isActive && (
          <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-8 bg-[var(--sat-accent-primary)] rounded-r-md" />
        )}
        {icon}
        {badge !== undefined && (
          <div className="absolute top-1.5 right-1.5 flex h-3 min-w-[12px] items-center justify-center rounded-full bg-[var(--sat-accent-primary)] px-0.5 text-[var(--sat-type-xs)] font-bold text-[var(--sat-text-inverse)]">
            {typeof badge === "number" ? badge : ""}
          </div>
        )}
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        <span className="text-xs">{label}</span>
      </TooltipContent>
    </Tooltip>
  );
};
