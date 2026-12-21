import { Icon } from "@workspace/ui/components/icons";
import { FileIcon } from "@workspace/ui/components/file-tree";
import { Button } from "@workspace/ui/components/ui/button";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import { dirname, stemOf } from "@workspace/ui";
import { cn } from "@workspace/ui/lib/utils";
import { useMemo } from "react";
import { useRecentsStore } from "../../features/workspace";

interface DockRecentFilesProps {
  onOpenNote: (path: string) => void;
  activePath?: string | null;
}

function isRecentFilePath(path: string): boolean {
  return Boolean(path) && !path.startsWith("folder://") && !path.startsWith("view://");
}

/**
 * Recent-files dock list: flat chronological order (newest first) from the
 * recents LRU. Excludes non-file virtual URIs (`folder://`, `view://`).
 */
export function DockRecentFiles({
  onOpenNote,
  activePath,
}: DockRecentFilesProps) {
  const paths = useRecentsStore((s) => s.paths);
  const clearRecents = useRecentsStore((s) => s.clearRecents);
  const removeRecent = useRecentsStore((s) => s.removeRecent);

  const filePaths = useMemo(() => paths.filter(isRecentFilePath), [paths]);

  return (
    <div className="flex h-full min-h-0 flex-col text-[var(--sat-text-primary)]">
      {filePaths.length > 0 && (
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 px-2.5 pt-1 text-[var(--sat-text-muted)]">
          <span className="sat-type-micro tabular-nums">
            <span data-testid="recents-count">{filePaths.length}</span>{" "}
            {filePaths.length === 1 ? "file" : "files"}
          </span>
          <ToolbarIconButton
            size="icon"
            label="Clear recent files"
            onClick={clearRecents}
            className="h-6 w-6 hover:bg-[var(--sat-surface-2)]"
            icon={<Icon name="trash" size={14} />}
          />
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-1 pb-2 basalt-slim-scroll">
        {filePaths.length === 0 ? (
          <div className="flex h-full min-h-0 flex-col items-center justify-center p-4 text-center sat-type-compact text-[var(--sat-text-muted)]">
            <Icon
              name="clock"
              size={24}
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
          <ul className="flex flex-col gap-px">
            {filePaths.map((path) => {
              const title = stemOf(path);
              const folder = dirname(path);
              const isActive = Boolean(activePath && path === activePath);
              return (
                <li
                  key={path}
                  className={cn(
                    "group relative flex h-[26px] items-center rounded-[var(--sat-radius-sm)] hover:bg-[var(--sat-surface-2)]",
                    isActive && "bg-[var(--sat-surface-2)]",
                  )}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => onOpenNote(path)}
                    aria-label={title}
                    className={cn(
                      "flex h-full min-w-0 flex-1 items-center justify-start gap-1.5 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact font-normal text-[var(--sat-text-primary)] hover:bg-transparent",
                      isActive && "font-medium",
                    )}
                  >
                    <FileIcon />
                    <span className="min-w-0 flex-1 truncate text-left">
                      {title}
                    </span>
                    {folder && (
                      <span className="max-w-[42%] shrink-0 truncate sat-type-micro text-[var(--sat-text-muted)] opacity-60 transition-opacity group-hover:opacity-0 group-focus-within:opacity-0">
                        {folder}
                      </span>
                    )}
                  </Button>
                  <ToolbarIconButton
                    size="icon"
                    label={`Remove ${title} from recent files`}
                    onClick={() => removeRecent(path)}
                    className="absolute right-1 size-5 shrink-0 opacity-0 focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100"
                    icon={<Icon name="x" size={12} />}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
