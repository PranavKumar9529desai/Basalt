import { Icon } from "@workspace/ui/components/icons";
import { FileIcon } from "@workspace/ui/components/file-tree";
import { Button } from "@workspace/ui/components/ui/button";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import { dirname, stemOf } from "@workspace/ui";
import { cn } from "@workspace/ui/lib/utils";
import { useMemo, useState } from "react";
import { useRecentsStore } from "../../features/workspace";

interface DockRecentFilesProps {
  onOpenNote: (path: string) => void;
}

interface RecentFolderGroup {
  folder: string;
  label: string;
  paths: string[];
}

/** Newest-first paths folded into one section per parent folder. */
function groupPathsByFolder(paths: readonly string[]): RecentFolderGroup[] {
  const groups = new Map<string, string[]>();
  for (const path of paths) {
    const folder = dirname(path);
    const bucket = groups.get(folder);
    if (bucket) bucket.push(path);
    else groups.set(folder, [path]);
  }
  return [...groups].map(([folder, groupPaths]) => ({
    folder,
    label: folder || "Vault root",
    paths: groupPaths,
  }));
}

/**
 * Recent-files dock list (T4): newest-first from the recents LRU, grouped by
 * parent folder. Rows open the note; each row removes itself and the header
 * button clears the list.
 */
export function DockRecentFiles({ onOpenNote }: DockRecentFilesProps) {
  const paths = useRecentsStore((s) => s.paths);
  const clearRecents = useRecentsStore((s) => s.clearRecents);
  const removeRecent = useRecentsStore((s) => s.removeRecent);
  const [collapsedFolders, setCollapsedFolders] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const groups = useMemo(() => groupPathsByFolder(paths), [paths]);

  const toggleFolder = (folder: string) => {
    setCollapsedFolders((previous) => {
      const next = new Set(previous);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col text-[var(--sat-text-primary)]">
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-[var(--sat-layout-border)] px-2">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate sat-type-body font-medium text-[var(--sat-text-primary)]">
            Recent files
          </span>
          {paths.length > 0 && (
            <span
              data-testid="recents-count"
              className="shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-muted)]"
            >
              {paths.length}
            </span>
          )}
        </div>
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
          <div className="flex flex-col gap-1">
            {groups.map((group) => {
              const collapsed = collapsedFolders.has(group.folder);
              return (
                <section
                  key={group.folder}
                  aria-label={group.label}
                  className="flex flex-col gap-0.5"
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-expanded={!collapsed}
                    aria-label={`${collapsed ? "Expand" : "Collapse"} ${group.label.toLowerCase()}`}
                    onClick={() => toggleFolder(group.folder)}
                    className="h-6 w-full justify-start gap-1 rounded-[var(--sat-radius-sm)] px-1.5 sat-type-label font-medium text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
                  >
                    <Icon
                      name="chevron-right"
                      size={12}
                      className={cn(
                        "shrink-0 transition-transform duration-100",
                        !collapsed && "rotate-90",
                      )}
                    />
                    <span className="min-w-0 truncate">{group.label}</span>
                    <span className="ml-auto shrink-0 rounded-full bg-[var(--sat-surface-3)] px-1.5 sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
                      {group.paths.length}
                    </span>
                  </Button>
                  {!collapsed && (
                    <ul className="flex flex-col gap-0.5 pl-3">
                      {group.paths.map((path) => (
                        <li
                          key={path}
                          className="group flex items-center rounded-[var(--sat-radius-md)] hover:bg-[var(--sat-surface-3)]"
                        >
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => onOpenNote(path)}
                            className="h-6 min-w-0 flex-1 justify-start gap-2 rounded-[var(--sat-radius-md)] px-1.5 sat-type-body font-normal text-[var(--sat-text-primary)] hover:bg-transparent"
                          >
                            <FileIcon />
                            <span className="min-w-0 truncate text-left">
                              {stemOf(path)}
                            </span>
                          </Button>
                          <ToolbarIconButton
                            size="icon"
                            label={`Remove ${stemOf(path)} from recent files`}
                            onClick={() => removeRecent(path)}
                            className="mr-1 size-5 shrink-0 opacity-0 focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100"
                            icon={<Icon name="x" size={12} />}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
