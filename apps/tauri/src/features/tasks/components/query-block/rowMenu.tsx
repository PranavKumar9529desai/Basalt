/**
 * ```tasks row-action menu island. Mounted by the host into each row's
 * `[data-slot="task-row-actions"]` anchor. The anchor stays hidden until the
 * host marks the container `.cm-task-island` (live mode), so reading and
 * search-preview surfaces show rows without action chrome.
 */
import {
  IconCircleCheck,
  IconDots,
  IconExternalLink,
  IconPencil,
} from "@tabler/icons-react";
import type { TaskRowActionFn } from "@workspace/editor";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";

export function TaskRowActions({
  rowEl,
  onToggleTask,
  onEditTask,
}: {
  rowEl: HTMLElement;
  onToggleTask?: TaskRowActionFn;
  onEditTask?: TaskRowActionFn;
}) {
  const path = rowEl.dataset.path ?? "";
  const line = Number(rowEl.dataset.line ?? "0");
  const noteLink = rowEl.querySelector<HTMLAnchorElement>(".cm-task-backlink");

  const toggle = () => onToggleTask?.(path, line);
  const edit = () => onEditTask?.(path, line);
  const openNote = () => noteLink?.click();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Task actions"
        className="flex size-6 cursor-pointer items-center justify-center rounded text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] data-[popup-open]:bg-[var(--sat-surface-3)] data-[popup-open]:text-[var(--sat-text-primary)]"
      >
        <IconDots />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onToggleTask ? (
          <DropdownMenuItem onClick={toggle}>
            <IconCircleCheck />
            Toggle task
          </DropdownMenuItem>
        ) : null}
        {onEditTask ? (
          <DropdownMenuItem onClick={edit}>
            <IconPencil />
            Edit…
          </DropdownMenuItem>
        ) : null}
        {noteLink ? <DropdownMenuSeparator /> : null}
        {noteLink ? (
          <DropdownMenuItem onClick={openNote}>
            <IconExternalLink />
            Open note
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}