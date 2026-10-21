import { useState } from "react";

export interface AssetViewerProps {
  url: string;
  kind: "image" | "audio" | "video";
  name: string;
}

export function AssetViewer({ url, kind, name }: AssetViewerProps) {
  const [failed, setFailed] = useState(false);
  const onError = () => setFailed(true);

  return (
    <div className="flex h-full w-full items-center justify-center overflow-auto bg-[var(--sat-surface-base)] p-4">
      {failed ? (
        <span className="text-xs text-[var(--sat-state-error)]">
          Could not load {name}
        </span>
      ) : kind === "image" ? (
        <img
          className="max-h-full max-w-full object-contain"
          src={url}
          alt={name}
          onError={onError}
        />
      ) : kind === "audio" ? (
        // Vault media has no sidecar caption files; captions are not available.
        // oxlint-disable-next-line jsx-a11y/media-has-caption
        <audio controls src={url} onError={onError} />
      ) : (
        // oxlint-disable-next-line jsx-a11y/media-has-caption
        <video
          controls
          src={url}
          className="max-h-full max-w-full"
          onError={onError}
        />
      )}
    </div>
  );
}
