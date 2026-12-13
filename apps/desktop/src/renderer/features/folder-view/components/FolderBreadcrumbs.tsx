import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { folderUriFor, joinPath, segmentsOf } from "@workspace/utils";

const COMPACT_BREADCRUMB_WIDTH = 320;
const COMPACT_VISIBLE_TAIL = 2;

interface FolderBreadcrumbsProps {
  folderPath: string;
  onNavigate: (folderUri: string, event?: ReactMouseEvent) => void;
}

/** Clickable vault-relative breadcrumb trail for a `folder base` header. */
export function FolderBreadcrumbs({
  folderPath,
  onNavigate,
}: FolderBreadcrumbsProps) {
  const navRef = useRef<HTMLElement>(null);
  const [compact, setCompact] = useState(false);
  const segments = segmentsOf(folderPath);
  const crumbs = segments.map((name, index) => {
    const path = segments
      .slice(0, index + 1)
      .reduce((acc, part) => joinPath(acc, part), "");
    return { name, path };
  });

  useEffect(() => {
    const element = navRef.current;
    if (!element) return;
    const update = () => {
      const width = element.getBoundingClientRect().width;
      setCompact(width > 0 && width < COMPACT_BREADCRUMB_WIDTH);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const collapsed = compact && crumbs.length > COMPACT_VISIBLE_TAIL;
  const hiddenCrumbs = collapsed ? crumbs.slice(0, -COMPACT_VISIBLE_TAIL) : [];
  const visibleCrumbs = collapsed ? crumbs.slice(-COMPACT_VISIBLE_TAIL) : crumbs;

  return (
    <nav
      ref={navRef}
      aria-label="Folder breadcrumbs"
      data-breadcrumbs-compact={collapsed ? "true" : undefined}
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

      {collapsed && (
        <span className="flex min-w-0 items-center gap-0.5">
          <Icon
            name="chevron-right"
            size={12}
            className="shrink-0 text-[var(--sat-text-faint)]"
          />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  aria-label="Show hidden folders"
                  className="h-6 px-1.5 sat-type-compact text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
                />
              }
            >
              …
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-64 min-w-40">
              {hiddenCrumbs.map((crumb) => (
                <DropdownMenuItem
                  key={crumb.path}
                  onClick={(event) => onNavigate(folderUriFor(crumb.path), event)}
                >
                  <Icon name="folder" size={13} />
                  <span className="min-w-0 truncate">{crumb.name}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      )}

      {visibleCrumbs.map((crumb, index) => {
        const isLast = index === visibleCrumbs.length - 1;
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
