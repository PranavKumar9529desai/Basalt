import type { MouseEvent as ReactMouseEvent } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { folderUriFor, joinPath, segmentsOf } from "@workspace/utils";

interface FolderBreadcrumbsProps {
  folderPath: string;
  onNavigate: (folderUri: string, event?: ReactMouseEvent) => void;
}

/** Clickable vault-relative breadcrumb trail for a `folder base` header. */
export function FolderBreadcrumbs({
  folderPath,
  onNavigate,
}: FolderBreadcrumbsProps) {
  const segments = segmentsOf(folderPath);
  const crumbs = segments.map((name, index) => {
    const path = segments
      .slice(0, index + 1)
      .reduce((acc, part) => joinPath(acc, part), "");
    return { name, path };
  });

  return (
    <nav
      aria-label="Folder breadcrumbs"
      className="flex min-w-0 items-center gap-0.5 overflow-hidden"
    >
      {crumbs.length === 0 ? (
        <span className="inline-flex min-w-0 items-center gap-1.5 truncate px-1.5 py-0.5 sat-type-compact font-medium text-[var(--sat-text-primary)]">
          <Icon
            name="folder"
            size={14}
            className="shrink-0 text-[var(--sat-text-muted)]"
          />
          <span aria-current="page" className="truncate">
            Vault
          </span>
        </span>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={(event) => onNavigate(folderUriFor(""), event)}
          className="h-6 shrink-0 gap-1 px-1.5 sat-type-compact text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
        >
          <Icon name="folder" size={13} className="shrink-0" />
          <span>Vault</span>
        </Button>
      )}

      {crumbs.map((crumb, index) => {
        const isLast = index === crumbs.length - 1;
        return (
          <span
            key={crumb.path}
            className="flex min-w-0 items-center gap-0.5"
          >
            <Icon
              name="chevron-right"
              size={12}
              className="shrink-0 text-[var(--sat-text-faint)]"
            />
            {isLast ? (
              <span
                aria-current="page"
                className="min-w-0 truncate px-1.5 py-0.5 sat-type-compact font-medium text-[var(--sat-text-primary)]"
              >
                {crumb.name}
              </span>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={(event) =>
                  onNavigate(folderUriFor(crumb.path), event)
                }
                className="h-6 min-w-0 max-w-[140px] shrink px-1.5 sat-type-compact text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
              >
                <span className="truncate">{crumb.name}</span>
              </Button>
            )}
          </span>
        );
      })}
    </nav>
  );
}
