import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";

export interface ViewActionsMenuProps {
  viewName: string;
  deleteDisabled: boolean;
  onDuplicate: () => void;
  onDelete: () => void;
}

/** "⋮" actions menu for the view being configured (duplicate / delete). */
export function ViewActionsMenu({ viewName, deleteDisabled, onDuplicate, onDelete }: ViewActionsMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button type="button" variant="ghost" size="icon-xs" aria-label="View actions" />
        }
      >
        <span>⋮</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onDuplicate}>Duplicate view</DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          data-agent-confirm={`Deletes the "${viewName}" view`}
          disabled={deleteDisabled}
          onClick={onDelete}
        >
          Delete view
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
