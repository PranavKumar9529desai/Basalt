import { Icon } from "@workspace/ui/components/icons";
import { useCachedPreview } from "@workspace/views";
import { expectSuccess, queries } from "@workspace/platform";
import { useEffect, useState } from "react";
import { detectTheme, getDrawingSvgPreview } from "../lib/export";
import { HighlightedText } from "@workspace/ui/components/palette-shell";

export interface DrawingPreviewProps {
  path: string;
  query?: string;
  matchText?: string;
  matchLine?: number;
  rawContent?: string;
}

const previewCache = new Map<string, string>();

/**
 * Rich vector SVG preview for Excalidraw drawings (.excalidraw and .excalidraw.md)
 * rendered directly inside the search modal preview pane.
 */
export function DrawingPreview({
  path,
  matchText,
  query = "",
}: DrawingPreviewProps) {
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

  // The cache key includes the theme mode: a light-mode and a dark-mode SVG
  // of the same drawing are different values.
  const cacheKey = `${themeMode}:${path}`;
  const {
    value: svgHtml,
    loading,
    error,
  } = useCachedPreview<string>(cacheKey, {
    cache: previewCache,
    debounceMs: 60,
    label: "[DrawingPreview] Failed to render SVG preview",
    errorMessage: "Failed to load drawing preview.",
    emptyMessage: "Empty drawing or no visible elements.",
    load: () =>
      getDrawingSvgPreview(
        (p) => queries.read_drawing({ path: p }).then(expectSuccess),
        path,
      ),
  });

  if (loading) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <Icon name="pencil" className="size-8 animate-pulse opacity-50" />
        <span className="sat-type-compact">Rendering drawing preview…</span>
      </div>
    );
  }

  if (error || !svgHtml) {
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
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--sat-surface-1)]">
      {matchText && (
        <div className="pointer-events-none absolute left-3 top-2 z-10 flex max-w-[min(100%,360px)] items-center gap-1 rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/90 px-2 py-0.5 sat-type-micro text-[var(--sat-text-secondary)] backdrop-blur-sm">
          <span className="text-[var(--sat-text-muted)]">Matched:</span>
          <span className="truncate font-semibold text-[var(--sat-text-primary)]">
            <HighlightedText text={matchText} query={query} />
          </span>
        </div>
      )}
      <div
        className="flex flex-1 items-center justify-center overflow-hidden p-4 [&>svg]:max-h-full [&>svg]:max-w-full [&>svg]:h-auto [&>svg]:w-auto"
        // eslint-disable-next-line react/no-danger -- SVG comes from the native drawing exporter, never from note HTML
        dangerouslySetInnerHTML={{ __html: svgHtml }}
      />
    </div>
  );
}
