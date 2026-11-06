import {
  IconExternalLink,
  IconFileCode,
  IconFileText,
  IconFolder,
  IconPhoto,
  IconVideo,
  IconVolume,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { FileNodeBody, type FileNodeDisplay } from "./FileNodeBody";

interface FileNodeContentProps {
  display: FileNodeDisplay;
  onOpenNote: (event?: React.MouseEvent) => void;
  onMediaPlayingChange: (isPlaying: boolean) => void;
}

export function FileNodeContent({
  display,
  onOpenNote,
  onMediaPlayingChange,
}: FileNodeContentProps) {
  const { borderColor, fileName, filePath, subpath, isFolder, isMarkdown, mediaType } =
    display;

  return (
    <div
      className="w-full h-full rounded-md border-2 bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] shadow-sm overflow-hidden flex flex-col"
      style={{ borderColor, contain: "layout style paint" }}
    >
      <div
        className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/60 cursor-grab active:cursor-grabbing select-none"
        onDoubleClick={onOpenNote}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {isFolder ? (
            <IconFolder size={15} className="text-[var(--sat-state-info)] shrink-0" />
          ) : isMarkdown ? (
            <IconFileText
              size={15}
              className="text-[var(--sat-accent-primary)] shrink-0"
            />
          ) : mediaType === "image" ? (
            <IconPhoto size={15} className="text-[var(--sat-accent-green)] shrink-0" />
          ) : mediaType === "video" ? (
            <IconVideo
              size={15}
              className="text-[var(--sat-accent-orange)] shrink-0"
            />
          ) : mediaType === "audio" ? (
            <IconVolume
              size={15}
              className="text-[var(--sat-accent-purple)] shrink-0"
            />
          ) : (
            <IconFileCode
              size={15}
              className="text-[var(--sat-text-muted)] shrink-0"
            />
          )}
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="text-xs font-semibold truncate text-[var(--sat-text-primary)]">
                  {fileName}
                </span>
              }
            />
            <TooltipContent side="bottom">
              <span>{filePath}</span>
            </TooltipContent>
          </Tooltip>
          {subpath && (
            <span className="text-[var(--sat-type-xs)] px-1 py-0.5 rounded bg-[var(--sat-surface-3)] text-[var(--sat-text-muted)] shrink-0">
              {subpath}
            </span>
          )}
        </div>
        {(isMarkdown || isFolder) && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="sat-ghost"
                  size="icon-xs"
                  onClick={onOpenNote}
                  className="hover:bg-[var(--sat-surface-3)]"
                  aria-label={isFolder ? "Reveal folder" : "Open note in tab"}
                >
                  <IconExternalLink size={13} />
                </Button>
              }
            />
            <TooltipContent>
              {isFolder ? "Reveal folder" : "Open note in tab"}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      <FileNodeBody
        display={display}
        onMediaPlayingChange={onMediaPlayingChange}
      />
    </div>
  );
}
