import { memo } from "react";
import { formatSize } from "@workspace/ui";
import { Badge } from "@workspace/ui/components/ui/badge";
import { Button } from "@workspace/ui/components/ui/button";
import { FileIcon } from "@workspace/ui/components/file-tree";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import type { AssetInfo } from "../types";

interface AssetRowProps {
  asset: AssetInfo;
  onOpen?: (path: string) => void;
}

/** One attachment row: name, size, reference count, orphan state. */
export const AssetRow = memo(function AssetRow({ asset, onOpen }: AssetRowProps) {
  const totalRefs = asset.embeds_by.length + asset.linked_by.length;
  const isOrphan = totalRefs === 0;

  return (
    <Button
      type="button"
      variant="ghost"
      onClick={() => onOpen?.(asset.path)}
      className="group my-[1px] flex h-[24px] w-full items-center justify-start gap-2 rounded-[var(--sat-radius-md)] px-2 text-left sat-type-body font-normal hover:bg-[var(--sat-surface-3)]"
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <span className="flex size-4 shrink-0 items-center justify-center">
              <FileIcon />
            </span>
          }
        />
        <TooltipContent side="bottom">
          <span className="capitalize">{asset.file_type}</span>
        </TooltipContent>
      </Tooltip>

      <span className="min-w-0 flex-1 truncate text-[var(--sat-text-primary)]">
        {asset.file_name}
      </span>

      <span className="shrink-0 sat-type-label tabular-nums text-[var(--sat-text-muted)]">
        {formatSize(asset.size_bytes)}
      </span>

      {totalRefs > 0 && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Badge
                variant="secondary"
                className="h-4 shrink-0 rounded-full px-1 sat-type-micro tabular-nums text-[var(--sat-text-muted)]"
              >
                {totalRefs}
              </Badge>
            }
          />
          <TooltipContent side="bottom">
            Referenced by {totalRefs} {totalRefs === 1 ? "note" : "notes"}
          </TooltipContent>
        </Tooltip>
      )}

      {isOrphan && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Badge
                variant="outline"
                className="h-4 shrink-0 rounded-full border-[var(--sat-state-warning)]/35 bg-[var(--sat-state-warning)]/10 px-1.5 sat-type-micro text-[var(--sat-state-warning)]"
              >
                orphan
              </Badge>
            }
          />
          <TooltipContent side="bottom">Not referenced by any note</TooltipContent>
        </Tooltip>
      )}
    </Button>
  );
});
