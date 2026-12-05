import { Icon } from "@workspace/ui/components/icons";
import { useCachedPreview } from "@workspace/views";
import { expectSuccess, queries } from "@workspace/platform";
import { useEffect, useState } from "react";
import { detectTheme, getDrawingSvgPreview } from "../lib/export";
import { HighlightedText } from "@workspace/ui/components/palette-shell";

export interface DrawingPreviewProps {
  path: string;
  variant?: "full" | "compact";
  version?: string;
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
  variant = "full",
  version = "",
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

  // The cache key includes theme mode and version so edits on disk invalidate
  // the rendered SVG.
  const cacheKey = `${themeMode}:${path}:${version}`;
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

  if (error || !svgHtml) {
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
      <div
        className={
          variant === "compact"
            ? "flex h-full w-full flex-1 items-center justify-center overflow-hidden p-2 [&>svg]:h-full [&>svg]:w-full"
            : "flex flex-1 items-center justify-center overflow-hidden p-4 [&>svg]:max-h-full [&>svg]:max-w-full [&>svg]:h-auto [&>svg]:w-auto"
        }
        // eslint-disable-next-line react/no-danger -- SVG comes from the native drawing exporter, never from note HTML
        dangerouslySetInnerHTML={{ __html: svgHtml }}
      />
    </div>
  );
}
