import { Icon } from "@workspace/ui/components/icons";
import { emitPreviewEvent, normalizePreviewSvg, PreviewLruCache, type NormalizedPreviewSvg, type PreviewAlign, getViewEndpoints } from "@workspace/views";
import { PreviewFrame, useCachedPreview } from "@workspace/views/react";
import { expectSuccess } from "@workspace/platform";
import {
  useViewServices,
} from "@workspace/views/react";
import { useEffect, useRef, useState } from "react";
import { detectTheme, getDrawingSvgPreview } from "../lib/export";
import { HighlightedText } from "@workspace/ui/components/palette-shell";

export interface DrawingPreviewProps {
  path: string;
  variant?: "full" | "compact";
  align?: PreviewAlign;
  version?: string;
  query?: string;
  matchText?: string;
  matchLine?: number;
  rawContent?: string;
}

/**
 * Rich vector SVG preview for Excalidraw drawings (.excalidraw and .excalidraw.md)
 * rendered directly inside the search modal preview pane.
 */
export function DrawingPreview({
  path,
  variant = "full",
  align,
  version = "",
  matchText,
  query = "",
}: DrawingPreviewProps) {
  const services = useViewServices();
  const previewCacheRef = useRef<PreviewLruCache<NormalizedPreviewSvg | null> | null>(null);
  if (!previewCacheRef.current) {
    previewCacheRef.current = new PreviewLruCache<NormalizedPreviewSvg | null>(32);
  }
  useEffect(() => {
    return () => {
      previewCacheRef.current?.clear();
    };
  }, []);
  const [themeMode, setThemeMode] = useState<"light" | "dark">(detectTheme);

  useEffect(() => {
    const el = document.documentElement;
    const observer = new MutationObserver(() => setThemeMode(detectTheme()));
    observer.observe(el, {
      attributes: true,
      attributeFilter: ["data-theme-mode"],
    });
    return () => observer.disconnect();
  }, []);

  // The cache key includes theme mode and version so edits on disk invalidate
  // the rendered SVG.
  const effectiveAlign = align ?? "center";
  const cacheKey = `${themeMode}:${effectiveAlign}:${path}:${version}`;
  const {
    value: normalized,
    loading,
    error,
  } = useCachedPreview<NormalizedPreviewSvg>(cacheKey, {
    cache: previewCacheRef.current,
    debounceMs: variant === "compact" ? 0 : 60,
    label: "[DrawingPreview] Failed to render SVG preview",
    errorMessage: "Failed to load drawing preview.",
    emptyMessage: "Empty drawing or no visible elements.",
    load: async () => {
      const svg = await getDrawingSvgPreview(
        (p) =>
          (services.endpoints ?? getViewEndpoints()).queries
            .read_drawing({ path: p })
            .then(expectSuccess),
        path,
        { findLinkTarget: services.findLinkTarget },
      );
      return svg ? normalizePreviewSvg(svg, effectiveAlign) : null;
    },
  });

  useEffect(() => {
    if (!loading && (normalized || error)) {
      emitPreviewEvent({
        stage: "settled",
        path,
        viewType: "drawing",
        variant,
      });
    }
  }, [loading, normalized, error, path, variant]);

  if (loading) {
    if (variant === "compact") {
      return (
        <div className="flex h-full w-full items-center justify-center p-3 text-[var(--sat-text-muted)]">
          <Icon name="pencil" className="size-6 animate-pulse opacity-40" />
        </div>
      );
    }
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <Icon name="pencil" className="size-8 animate-pulse opacity-50" />
        <span className="sat-type-compact">Rendering drawing preview…</span>
      </div>
    );
  }

  if (error || !normalized) {
    if (variant === "compact") {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-3 text-[var(--sat-text-faint)]">
          <Icon name="photo-off" className="size-6 opacity-40" />
          <span className="sat-type-micro">Empty drawing</span>
        </div>
      );
    }
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <Icon name="photo-off" className="size-8 opacity-40" />
        <span className="sat-type-compact">
          {error ?? "No preview available"}
        </span>
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden">
      {variant === "full" && matchText && (
        <div className="pointer-events-none absolute left-3 top-2 z-10 flex max-w-[min(100%,360px)] items-center gap-1 rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/90 px-2 py-0.5 sat-type-micro text-[var(--sat-text-secondary)] backdrop-blur-sm">
          <span className="text-[var(--sat-text-muted)]">Matched:</span>
          <span className="truncate font-semibold text-[var(--sat-text-primary)]">
            <HighlightedText text={matchText} query={query} />
          </span>
        </div>
      )}
      <PreviewFrame
        fit="contain"
        variant={variant}
        align={align}
        intrinsicSize={normalized.intrinsicSize}
        className="min-h-0 flex-1"
      >
        <div
          className="h-full w-full [&>svg]:block [&>svg]:h-full [&>svg]:w-full"
          // eslint-disable-next-line react/no-danger -- SVG comes from the native drawing exporter, never from note HTML
          dangerouslySetInnerHTML={{ __html: normalized.svgHtml }}
        />
      </PreviewFrame>
    </div>
  );
}
