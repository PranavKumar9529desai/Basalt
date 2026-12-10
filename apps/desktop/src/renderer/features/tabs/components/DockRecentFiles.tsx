import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { segmentsOf, stemOf } from "@workspace/ui";
import { useRecentsStore } from "../store/recents";

interface DockRecentFilesProps {
  onOpenNote: (path: string) => void;
}

/**
 * Recent-files dock list (T4): newest-first from the recents LRU. Rows open
 * the note; the header button clears the list.
 */
export function DockRecentFiles({ onOpenNote }: DockRecentFilesProps) {
  const paths = useRecentsStore((s) => s.paths);
  const clearRecents = useRecentsStore((s) => s.clearRecents);

  return (
    <div className="flex h-full min-h-0 flex-col text-[var(--sat-text-primary)]">
      <div className="flex items-center justify-between px-2 py-1 border-b border-[var(--sat-layout-border)] text-[var(--sat-text-muted)]">
        <span className="sat-type-label font-medium uppercase tracking-wider">
          Recent files
        </span>
        {paths.length > 0 && (
          <ToolbarIconButton
            size="icon"
            label="Clear recent files"
            onClick={clearRecents}
            className="h-6 w-6 hover:bg-[var(--sat-surface-2)]"
            icon={<Icon name="trash" size={14} />}
          />
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-1 py-1.5">
        {paths.length === 0 ? (
          <div className="flex h-full min-h-0 flex-col items-center justify-center p-4 text-center sat-type-compact text-[var(--sat-text-muted)]">
            <Icon
              name="clock"
              size={28}
              className="mb-2 opacity-40 text-[var(--sat-text-muted)]"
            />
            <p className="font-medium text-[var(--sat-text-primary)] mb-1">
              No recent files
            </p>
            <p className="max-w-44 sat-type-label leading-relaxed">
              Notes you open show up here, newest first.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {paths.map((path) => {
              const dir = segmentsOf(path);
              dir.pop();
              return (
                <li key={path}>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => onOpenNote(path)}
                          className="w-full justify-start gap-2 px-2 py-1.5 h-auto text-left font-normal"
                        >
                          <span className="sat-type-body font-normal truncate">
                            {stemOf(path)}
                          </span>
                          {dir.length > 0 && (
                            <span className="ml-auto shrink-0 max-w-[45%] truncate sat-type-label text-[var(--sat-text-muted)]">
                              {dir.join("/")}
                            </span>
                          )}
                        </Button>
                      }
                    />
                    <TooltipContent>{path}</TooltipContent>
                  </Tooltip>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
