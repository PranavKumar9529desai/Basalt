import { useState } from "react";

import { Button } from "@workspace/ui/components/ui/button";

export interface AssetViewerProps {
  /** Resolved `asset://` URL, or null when the vault path could not be resolved. */
  url: string | null;
  kind: "image" | "audio" | "video" | "pdf" | "document" | "other";
  name: string;
  /** Hand the file to the OS default handler. Rendered on every unsupported path. */
  onOpenSystem?: () => void;
  /** Open the image in the fullscreen lightbox for zoom/pan studio experience. */
  onOpenLightbox?: () => void;
}

/** Kinds this component renders itself; everything else is an OS handoff. */
const RENDERABLE: Record<string, true> = {
  image: true,
  audio: true,
  video: true,
  pdf: true,
};

export function AssetViewer({
  url,
  kind,
  name,
  onOpenSystem,
  onOpenLightbox,
}: AssetViewerProps) {
  const [failed, setFailed] = useState(false);
  const onError = () => setFailed(true);

  const unsupported = !url || !RENDERABLE[kind];
  if (unsupported || failed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
        <span className="sat-type-compact text-[var(--sat-text-muted)]">
          {failed ? `Could not load ${name}` : `No in-app preview for ${name}`}
        </span>
        {onOpenSystem ? (
          <Button variant="outline" size="sm" onClick={onOpenSystem}>
            Open in system app
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center overflow-auto bg-[var(--sat-surface-1)] p-4">
      {kind === "image" ? (
        onOpenLightbox ? (
          <button
            type="button"
            onClick={onOpenLightbox}
            className="contents"
            aria-label="Open image in fullscreen"
          >
            <img
              className="max-h-full max-w-full object-contain cursor-zoom-in hover:opacity-95 transition-opacity"
              src={url}
              alt={name}
              onError={onError}
            />
          </button>
        ) : (
          <img
            className="max-h-full max-w-full object-contain"
            src={url}
            alt={name}
            onError={onError}
          />
        )
      ) : kind === "pdf" ? (
        // Chromium's built-in PDF viewer renders this: PDFium and the viewer
        // extension are both inside the CEF we ship (ADR-084). No `sandbox`
        // attribute — the viewer is an extension-host page and a sandboxed
        // frame would never load it. The viewport fragment (`#page=N`) is how
        // search results will open at a page (Phase 3).
        <iframe
          className="h-full w-full border-0 bg-white"
          src={url}
          title={name}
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
