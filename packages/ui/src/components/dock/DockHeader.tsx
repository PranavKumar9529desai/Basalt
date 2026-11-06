import { memo } from "react";
import type { FC, ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { Button } from "@workspace/ui/components/ui/button";

export interface DockAction {
  id: string;
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

/** Just the action buttons — reused by dock headers for view header actions. */
export const DockHeaderActions: FC<{ actions: DockAction[] }> = memo(
  ({ actions }) => (
    <div className="flex items-center gap-0.5">
      {actions.map((action) => (
        <Tooltip key={action.id}>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={action.label}
                onClick={action.onClick}
                disabled={action.disabled}
                className="text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] disabled:cursor-not-allowed"
              />
            }
          >
            {action.icon}
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <span className="sat-type-compact">{action.label}</span>
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  ),
);
