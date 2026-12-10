import { useState } from "react";

import { Button } from "@workspace/ui/components/ui/button";

export interface AssetViewerProps {
  /** Resolved `asset://` URL, or null when the vault path could not be resolved. */
  url: string | null;
  kind: "image" | "audio" | "video" | "pdf" | "document" | "other" | "html";
  name: string;
  /**
   * Host-minted `widget://<id>/index.html` URL for the `html` kind. `null`
   * means the host refused to mint one (not a widget, oversize, symlink) and
   * the unsupported presentation stands in. Absent for every other kind.
   */
  widgetUrl?: string | null;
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
  widgetUrl,
  onOpenSystem,
  onOpenLightbox,
}: AssetViewerProps) {
  const [failed, setFailed] = useState(false);
  const onError = () => setFailed(true);

  const fallback = (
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

  if (kind === "html") {
    if (!widgetUrl || failed) return fallback;
    // Widgets are untrusted documents. `allow-scripts` without
    // `allow-same-origin` gives the frame an opaque origin: it cannot read the
    // host DOM, cookies or `asset://`. No `allow-top-navigation` / `-popups`,
    // and no `postMessage` bridge — v1 is render-only (ADR-104).
    return (
      <iframe
        className="h-full w-full border-0 bg-[var(--sat-surface-1)]"
        src={widgetUrl}
        title={name}
        sandbox="allow-scripts"
      />
    );
  }

  if (!url || !RENDERABLE[kind] || failed) return fallback;

  return (
    <div className="flex h-full w-full items-center justify-center overflow-auto bg-[var(--sat-surface-1)] p-4">
      {kind === "image" ? (
        onOpenLightbox ? (
          // eslint-disable-next-line basalt/no-raw-button-in-apps -- Hit-surface: a display:contents button forwards the image's click without adding a wrapper box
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
        // extension ship inside Electron's Chromium (ADR-084). No `sandbox`
        // attribute — the viewer is an extension-host page and a sandboxed
        // frame would never load it. The viewport fragment (`#page=N`) is how
        // search results will open at a page (Phase 3).
        <iframe
          className="h-full w-full border-0 bg-[var(--sat-surface-1)]"
          src={url}
          title={name}
        />
      ) : kind === "audio" ? (
        // Vault media has no sidecar caption files; captions are not available.
        // oxlint-disable-next-line jsx-a11y/media-has-caption -- vault files carry no caption track to attach
        <audio controls src={url} onError={onError} />
      ) : (
        // oxlint-disable-next-line jsx-a11y/media-has-caption -- vault files carry no caption track to attach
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
