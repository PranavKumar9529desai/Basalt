import type { ReactNode } from "react";
import {
  IconPhoto,
  IconVideo,
  IconMusic,
  IconFileText,
  IconPaperclip,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { formatSize } from "@workspace/ui";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@workspace/ui/components/ui/tooltip";
import type { AssetInfo } from "../types";

function renderTypeIcon(type: string): ReactNode {
  switch (type) {
    case "image":
      return <IconPhoto size={14} className="text-[var(--sat-text-muted)] group-hover:text-[var(--sat-text-primary)] shrink-0" />;
    case "video":
      return <IconVideo size={14} className="text-[var(--sat-text-muted)] group-hover:text-[var(--sat-text-primary)] shrink-0" />;
    case "audio":
      return <IconMusic size={14} className="text-[var(--sat-text-muted)] group-hover:text-[var(--sat-text-primary)] shrink-0" />;
    case "document":
      return <IconFileText size={14} className="text-[var(--sat-text-muted)] group-hover:text-[var(--sat-text-primary)] shrink-0" />;
    default:
      return <IconPaperclip size={14} className="text-[var(--sat-text-muted)] group-hover:text-[var(--sat-text-primary)] shrink-0" />;
  }
}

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
      onClick={() => onOpen?.(asset.abs_path)}
      className="w-full items-center gap-2 px-2.5 py-1 text-left justify-start hover:bg-[var(--sat-surface-3)] group h-8 rounded text-[13px]"
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <span className="flex items-center shrink-0">
              {renderTypeIcon(asset.file_type)}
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

      <span className="shrink-0 text-[10px] text-[var(--sat-text-muted)] tabular-nums">
        {formatSize(asset.size_bytes)}
      </span>

      {totalRefs > 0 && (
        <span className="shrink-0 rounded bg-[var(--sat-surface-2)] px-1 py-px text-[10px] text-[var(--sat-text-muted)] tabular-nums">
          {totalRefs}
        </span>
      )}

      {isOrphan && (
        <Tooltip>
          <TooltipTrigger
            render={
              <span className="shrink-0 rounded bg-[var(--sat-state-warning)]/15 px-1 py-px text-[10px] text-[var(--sat-state-warning)]">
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
