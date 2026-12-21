import { Icon } from "@workspace/ui/components/icons";
import { CanvasCardEditor } from "../components/CanvasCardEditor";
import type { AssetKind } from "@workspace/ui";

type FileNodeMediaType = AssetKind;

export interface FileNodeDisplay {
  borderColor: string;
  fileName: string;
  filePath: string;
  subpath?: string;
  isFolder: boolean;
  isMarkdown: boolean;
  isVisible: boolean;
  loadError: string | null;
  noteContent: string | null;
  mediaUrl: string | null;
  mediaType: FileNodeMediaType;
}

interface FileNodeBodyProps {
  display: FileNodeDisplay;
  onMediaPlayingChange: (isPlaying: boolean) => void;
}

export function FileNodeBody({
  display,
  onMediaPlayingChange,
}: FileNodeBodyProps) {
  const {
    fileName,
    filePath,
    isFolder,
    isMarkdown,
    isVisible,
    loadError,
    noteContent,
    mediaUrl,
    mediaType,
  } = display;

  return (
    <div
      className={`flex-1 overflow-auto w-full h-full flex flex-col ${isMarkdown ? "p-0" : "p-3"}`}
    >
      {isVisible ? (
        isFolder ? (
          <div className="flex flex-col items-center justify-center h-full text-center sat-type-compact text-[var(--sat-text-muted)] p-2">
            <Icon name="folder" size={24} className="mb-1" />
            <span>{fileName}</span>
          </div>
        ) : isMarkdown ? (
          loadError ? (
            <div className="flex flex-col items-center justify-center h-full text-center sat-type-compact text-[var(--sat-text-muted)] p-2">
              <Icon name="alert-triangle"
                size={20}
                className="text-[var(--sat-accent-yellow)] mb-1"
              />
              <span>Could not load note</span>
              <span className="sat-type-micro opacity-70 truncate max-w-full mt-0.5">
                {filePath}
              </span>
            </div>
          ) : noteContent === null ? (
            <div className="flex items-center justify-center h-full sat-type-compact text-[var(--sat-text-muted)]">
              Loading...
            </div>
          ) : (
            <div className="flex-1 w-full h-full min-h-0 overflow-hidden">
              <CanvasCardEditor
                text={noteContent}
                isEditing={false}
                sourcePath={filePath}
              />
            </div>
          )
        ) : mediaUrl ? (
          mediaType === "image" ? (
            <div className="flex-1 flex items-center justify-center overflow-hidden">
              <img
                src={mediaUrl}
                alt={fileName}
                className="w-full h-full object-contain rounded select-none pointer-events-none"
                loading="lazy"
              />
            </div>
          ) : mediaType === "video" ? (
            <div className="flex-1 flex items-center justify-center overflow-hidden">
              <video
                src={mediaUrl}
                controls
                onPlay={() => onMediaPlayingChange(true)}
                onPause={() => onMediaPlayingChange(false)}
                className="w-full h-full object-contain rounded"
              >
                <track kind="captions" />
              </video>
            </div>
          ) : mediaType === "audio" ? (
            <div className="flex-1 flex flex-col items-center justify-center p-2">
              <audio
                src={mediaUrl}
                controls
                onPlay={() => onMediaPlayingChange(true)}
                onPause={() => onMediaPlayingChange(false)}
                className="w-full"
              >
                <track kind="captions" />
              </audio>
            </div>
          ) : mediaType === "pdf" ? (
            <iframe
              src={mediaUrl}
              className="w-full h-full rounded border-0"
              title={fileName}
            />
          ) : (
            <div className="flex flex-col items-center justify-center h-full sat-type-compact text-[var(--sat-text-muted)]">
              <Icon name="file-code" size={24} className="mb-1" />
              <span>{fileName}</span>
            </div>
          )
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-center sat-type-compact text-[var(--sat-text-muted)] p-2">
            <Icon name="photo" size={24} className="mb-1 opacity-50" />
            <span>{fileName}</span>
            <span className="sat-type-micro opacity-70">
              Media preview unavailable
            </span>
          </div>
        )
      ) : (
        <div
          className="canvas-node-placeholder flex-1 w-full h-full bg-[var(--sat-surface-2)]"
          aria-label="Canvas file content not loaded"
        />
      )}
    </div>
  );
}
