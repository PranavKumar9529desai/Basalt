import type { CSSProperties, MouseEvent as ReactMouseEvent } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { basename } from "@workspace/ui";
import { folderUriFor, isFolderUri } from "@workspace/utils";
import { useFolderBaseActions } from "../hooks/useFolderBaseActions";
import { formatCell } from "../lib/formatCell";
import { previewVersionFor } from "../lib/previewCache";
import type { BaseRow } from "../types";
import { NotePreview } from "./NotePreview";

const RATIO = "5 / 6";
const PREVIEW_WIDTH_RATIO = 0.46;
const PREVIEW_SLOTS = 3;

const PAPER_REST = [
  "translateY(0px) rotate(0deg)",
  "translateY(-5px) rotate(-2.4deg)",
  "translateY(-10px) rotate(2deg)",
] as const;
const PAPER_FAN = [
  "translateY(-10px) rotate(-1deg)",
  "translateY(-17px) rotate(-4deg)",
  "translateY(-24px) rotate(3deg)",
] as const;

const refreshTreeOnly = async () => {};

function mtimeForChild(path: string): string {
  return previewVersionFor({ path, cells: {}, group: null });
}

function childName(path: string): string {
  return basename(path) || path;
}

function BlankSheet() {
  return (
    <div
      data-folder-blank="true"
      className="flex h-full w-full flex-col justify-center gap-2 bg-[var(--sat-surface-1)] px-3 opacity-50"
    >
      <span className="h-1.5 w-3/4 rounded bg-[var(--sat-surface-3)]" />
      <span className="h-1.5 w-full rounded bg-[var(--sat-surface-3)]" />
      <span className="h-1.5 w-2/3 rounded bg-[var(--sat-surface-3)]" />
    </div>
  );
}

function FolderTile({ path }: { path: string }) {
  return (
    <div
      data-folder-folder-tile="true"
      className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--sat-surface-1)] p-2 text-[var(--sat-text-muted)]"
    >
      <Icon name="folder" className="size-5 shrink-0" />
      <span className="w-full truncate text-center sat-type-micro">
        {childName(path)}
      </span>
    </div>
  );
}

export interface FolderCardProps {
  row: BaseRow;
  cardWidth: number;
  folderPaths?: ReadonlySet<string>;
  onOpen: (path: string, event?: ReactMouseEvent) => void;
  onOpenMenu: (row: BaseRow, anchor: HTMLElement) => void;
}

export function FolderCard({
  row,
  cardWidth,
  folderPaths,
  onOpen,
  onOpenMenu,
}: FolderCardProps) {
  const { createNoteInFolder } = useFolderBaseActions(
    "",
    folderUriFor(row.path),
    refreshTreeOnly,
  );
  const label = formatCell(row.cells["file.name"]) || basename(row.path) || row.path;
  const previewChildren = row.preview_children ?? [];
  const childCount = row.child_count ?? previewChildren.length;
  const isEmpty = childCount === 0;
  const countLabel = isEmpty
    ? "Empty folder"
    : childCount === 1
      ? "1 item"
      : `${childCount} items`;

  const slots: Array<string | null> = isEmpty
    ? [null]
    : Array.from({ length: PREVIEW_SLOTS }, (_, index) => previewChildren[index] ?? null);
  const layers = slots.map((child, index) => ({ child, index })).reverse();
  const previewWidth = Math.max(80, Math.round(cardWidth * PREVIEW_WIDTH_RATIO));

  return (
    <div
      data-folder-card={row.path}
      className="group relative h-full w-full"
      style={{ aspectRatio: RATIO }}
    >
      <Button
        type="button"
        variant="ghost"
        aria-label={`${label}, ${countLabel}`}
        className="relative block h-full w-full overflow-hidden rounded-[var(--sat-radius-xl)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-0 text-left font-normal shadow-[var(--sat-shadow-md)] transition-all duration-200 hover:border-[var(--sat-accent-primary)] hover:bg-transparent focus-visible:border-[var(--sat-accent-primary)] motion-reduce:transition-none"
        onClick={(event) => onOpen(row.path, event)}
      >
        <div data-folder-stack="true" className="relative h-full w-full">
          <div
            data-folder-back="true"
            className="absolute inset-x-[13%] bottom-[27%] top-[9%] rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)]"
          />

          {layers.map(({ child, index }) => {
            const style = {
              "--paper-rest": PAPER_REST[index],
              "--paper-fan": PAPER_FAN[index],
              transitionDelay: `${index * 35}ms`,
              zIndex: 30 - index,
            } as CSSProperties;
            const folderChild =
              child !== null && (isFolderUri(child) || Boolean(folderPaths?.has(child)));
            return (
              <div
                key={child ?? `blank-${index}`}
                data-folder-paper={index}
                data-folder-preview-path={child ?? undefined}
                className="absolute inset-x-[9%] bottom-[3%] top-[6%] overflow-hidden rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] shadow-[var(--sat-shadow-md)] [transform:var(--paper-rest)] transition-[transform,border-color] duration-200 ease-out motion-safe:group-hover:[transform:var(--paper-fan)] motion-reduce:transition-none motion-reduce:group-hover:border-[var(--sat-accent-primary)]"
                style={style}
              >
                {child === null ? (
                  <BlankSheet />
                ) : folderChild ? (
                  <FolderTile path={child} />
                ) : (
                  <NotePreview
                    path={child}
                    mtime={mtimeForChild(child)}
                    cardWidth={previewWidth}
                  />
                )}
              </div>
            );
          })}

          <div
            data-folder-pocket="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 top-[70%]"
          >
            <div className="absolute -top-2 left-[14%] h-3 w-[38%] rounded-t-[var(--sat-radius-md)] border-x border-t border-[var(--sat-layout-border)] bg-[color-mix(in_srgb,var(--sat-surface-2)_78%,var(--sat-surface-3))] backdrop-blur-sm" />
            <div className="h-full rounded-t-[var(--sat-radius-lg)] border-x border-t border-[var(--sat-layout-border)] bg-[color-mix(in_srgb,var(--sat-surface-2)_82%,var(--sat-surface-3))] shadow-[var(--sat-shadow-md)] backdrop-blur-sm transition-transform duration-200 motion-safe:group-hover:[transform:translateY(2px)_rotate(-1deg)] motion-reduce:transition-none" />
          </div>

          <div className="pointer-events-none absolute bottom-2 left-3 z-50 max-w-[calc(100%-1.75rem)] pr-2">
            <div className="truncate sat-type-compact font-medium text-[var(--sat-text-primary)]">
              {label}
            </div>
            <div className="truncate sat-type-micro text-[var(--sat-text-muted)]">
              {countLabel}
            </div>
          </div>
        </div>
      </Button>

      <div className="absolute right-2 top-2 z-50 flex items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`New note in ${label}`}
          className="border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/90 text-[var(--sat-text-secondary)] shadow-sm backdrop-blur-sm hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
          onClick={(event) => {
            event.stopPropagation();
            void createNoteInFolder().catch(() => undefined);
          }}
        >
          <Icon name="plus" className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Actions for ${label}`}
          className="border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/90 text-[var(--sat-text-secondary)] shadow-sm backdrop-blur-sm hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
          onClick={(event) => {
            event.stopPropagation();
            onOpenMenu(row, event.currentTarget);
          }}
        >
          <Icon name="dots" className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
