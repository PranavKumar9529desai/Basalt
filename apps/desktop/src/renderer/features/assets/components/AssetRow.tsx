import { Button } from "@workspace/ui/components/ui/button";
import { formatSize } from "@workspace/ui";
import { FileIcon } from "@workspace/ui/components/file-tree";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@workspace/ui/components/ui/tooltip";
import type { AssetInfo } from "../types";

interface AssetRowProps {
  asset: AssetInfo;
  onOpen?: (path: string) => void;
}

export function AssetRow({ asset, onOpen }: AssetRowProps) {
  const totalRefs = asset.embeds_by.length + asset.linked_by.length;
  const isOrphan = totalRefs === 0;

  return (
    <Button
      type="button"
      variant="ghost"
      onClick={() => onOpen?.(asset.path)}
      className="w-full items-center gap-2 px-2.5 py-1 text-left justify-start hover:bg-[var(--sat-surface-3)] group h-8 rounded text-xs"
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <span className="flex items-center shrink-0">
              <FileIcon />
            </span>
          }
        />
        <TooltipContent side="bottom">
          <span className="capitalize">{asset.file_type}</span>
        </TooltipContent>
      </Tooltip>

      <span className="flex-1 truncate text-xs text-[var(--sat-text-primary)]">
        {asset.file_name}
      </span>

      <span className="shrink-0 text-[var(--sat-type-xs)] text-[var(--sat-text-muted)] tabular-nums">
        {formatSize(asset.size_bytes)}
      </span>

      {totalRefs > 0 && (
        <span className="shrink-0 rounded bg-[var(--sat-surface-2)] px-1 py-px text-[var(--sat-type-xs)] text-[var(--sat-text-muted)] tabular-nums">
          {totalRefs}
        </span>
      )}

      {isOrphan && (
        <Tooltip>
          <TooltipTrigger
            render={
              <span className="shrink-0 rounded bg-[var(--sat-state-warning)]/15 px-1 py-px text-[var(--sat-type-xs)] text-[var(--sat-state-warning)]">
                orphan
              </span>
            }
          />
          <TooltipContent side="bottom">
            <span>Not referenced by any note</span>
          </TooltipContent>
        </Tooltip>
      )}
    </Button>
  );
}
