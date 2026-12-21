import { Icon } from "@workspace/ui/components/icons";
import { memo, useEffect, useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { stemOf } from "@workspace/ui";
import type { TransclusionContent, TransclusionLoaderDeps } from "./loader";
import { loadTransclusionContent } from "./loader";
import type { TransclusionFrame } from "./types";

export interface FrameCamera {
  scrollX: number;
  scrollY: number;
  zoom: number;
}

interface FrameNodeProps {
  frame: TransclusionFrame;
  camera?: FrameCamera;
  loaderDeps?: TransclusionLoaderDeps;
  onOpenNote?: (path: string) => void;
}

export const FrameNode = memo(function FrameNode({
  frame,
  camera,
  loaderDeps,
  onOpenNote,
}: FrameNodeProps) {
  const [content, setContent] = useState<TransclusionContent | null>(null);

  const readNote = loaderDeps?.readNote;
  const findLinkTarget = loaderDeps?.findLinkTarget;
  const sourcePath = loaderDeps?.sourcePath;

  useEffect(() => {
    let active = true;
    void loadTransclusionContent(
      { notePath: frame.notePath, subpath: frame.subpath },
      { readNote, findLinkTarget, sourcePath },
    ).then((res) => {
      if (active) setContent(res);
    });
    return () => {
      active = false;
    };
  }, [frame.notePath, frame.subpath, readNote, findLinkTarget, sourcePath]);

  const zoom = camera?.zoom ?? 1;
  const left = camera ? (frame.x + camera.scrollX) * zoom : frame.x;
  const top = camera ? (frame.y + camera.scrollY) * zoom : frame.y;
  const width = frame.width * zoom;
  const height = frame.height * zoom;
  const title = content?.title || stemOf(frame.notePath) || frame.notePath;

  return (
    <div
      data-testid={`transclusion-frame-${frame.id}`}
      data-note-path={frame.notePath}
      style={{
        left: `${left}px`,
        top: `${top}px`,
        width: `${width}px`,
        height: `${height}px`,
      }}
      className="pointer-events-auto absolute z-10 flex flex-col overflow-hidden rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] shadow-sm"
    >
      <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2.5 py-1 sat-type-compact">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <Icon name="file-text"
            size={14}
            className="shrink-0 text-[var(--sat-accent-primary)]"
          />
          <span className="truncate font-semibold text-[var(--sat-text-primary)]">
            {title}
          </span>
          {frame.subpath && (
            <span className="shrink-0 rounded bg-[var(--sat-surface-3)] px-1 py-0.5 sat-type-micro text-[var(--sat-text-muted)]">
              #{frame.subpath}
            </span>
          )}
        </div>
        {onOpenNote && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Open ${title}`}
            onClick={(e) => {
              e.stopPropagation();
              onOpenNote(content?.notePath ?? frame.notePath);
            }}
          >
            <Icon name="external-link" size={12} />
          </Button>
        )}
      </div>

      <div className="flex-1 overflow-auto p-2.5 sat-type-compact leading-relaxed">
        {content === null ? (
          <div className="flex h-full items-center justify-center text-[var(--sat-text-muted)]">
            Loading note…
          </div>
        ) : content.status === "missing" ? (
          <div
            data-testid="transclusion-missing-card"
            className="flex h-full flex-col items-center justify-center gap-1 text-center text-[var(--sat-text-muted)]"
          >
            <Icon name="alert-triangle"
              size={18}
              className="text-[var(--sat-state-warning)]"
            />
            <span className="font-medium text-[var(--sat-text-secondary)]">
              Missing note
            </span>
            <span className="max-w-full truncate sat-type-label opacity-80">
              {frame.subpath
                ? `${frame.notePath}#${frame.subpath}`
                : frame.notePath}
            </span>
          </div>
        ) : content.lines.length === 0 ? (
          <div className="text-[var(--sat-text-muted)] italic">Empty note</div>
        ) : (
          <div className="flex flex-col gap-1 text-[var(--sat-text-primary)]">
            {content.lines.map((line, idx) => (
              <p key={`${idx}-${line}`} className="break-words">
                {line}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
});

interface TransclusionLayerProps {
  frames: readonly TransclusionFrame[];
  camera: FrameCamera;
  loaderDeps?: TransclusionLoaderDeps;
  onOpenNote?: (path: string) => void;
}

export const TransclusionLayer = memo(function TransclusionLayer({
  frames,
  camera,
  loaderDeps,
  onOpenNote,
}: TransclusionLayerProps) {
  if (frames.length === 0) return null;

  return (
    <div
      data-testid="transclusion-layer"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {frames.map((frame) => (
        <FrameNode
          key={frame.id}
          frame={frame}
          camera={camera}
          loaderDeps={loaderDeps}
          onOpenNote={onOpenNote}
        />
      ))}
    </div>
  );
});
