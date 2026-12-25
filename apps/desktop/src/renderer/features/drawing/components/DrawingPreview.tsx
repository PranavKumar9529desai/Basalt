import {
  emitPreviewEvent,
  normalizePreviewSvg,
  PreviewLruCache,
  type NormalizedPreviewSvg,
  type PreviewAlign,
} from "@workspace/ui/components/preview";
import { expectSuccess } from "@workspace/platform";
import { useEffect, useRef, useState } from "react";
import { detectTheme, getDrawingSvgPreview } from "../lib/export";
import {
  VendorHighlightedText as HighlightedText,
  VendorIcon as Icon,
  VendorPreviewFrame as PreviewFrame,
} from "../lib/vendorUi";
import type { DrawingViewContextValue } from "../lib/drawingViewContext";

function useCachedPreview<T>(
  key: string,
  options: {
    cache: PreviewLruCache<T | null>;
    load: () => Promise<T | null>;
    debounceMs?: number;
    label: string;
    errorMessage: string;
    emptyMessage?: string;
  },
): { value: T | null; loading: boolean; error: string | null } {
  const { cache, load, debounceMs = 50, label, errorMessage, emptyMessage } = options;
  const [value, setValue] = useState<T | null>(() =>
    cache.has(key) ? (cache.get(key) ?? null) : null,
  );
  const [loading, setLoading] = useState<boolean>(() => !cache.has(key));
  const [error, setError] = useState<string | null>(() =>
    cache.has(key) && (cache.get(key) ?? null) === null
      ? (emptyMessage ?? null)
      : null,
  );
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (cache.has(key)) {
      const cached = cache.get(key) ?? null;
      setValue(cached);
      setLoading(false);
      setError(cached === null ? (emptyMessage ?? null) : null);
      return;
    }
    setLoading(true);
    setError(null);
    let cancelled = false;
    const run = async () => {
      try {
        const result = await loadRef.current();
        if (cancelled) return;
        cache.set(key, result);
        setValue(result);
        setError(result === null ? (emptyMessage ?? null) : null);
      } catch (e) {
        if (cancelled) return;
        console.error(`Failed to load ${label} preview for ${key}:`, e);
        setValue(null);
        setError(errorMessage);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    if (debounceMs <= 0) {
      void run();
      return () => {
        cancelled = true;
      };
    }
    const timer = setTimeout(() => void run(), debounceMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, cache, debounceMs, label, errorMessage, emptyMessage]);
  return { value, loading, error };
}

export interface DrawingPreviewProps {
  path: string;
  variant?: "full" | "compact";
  align?: PreviewAlign;
  version?: string;
  query?: string;
  matchText?: string;
  matchLine?: number;
  rawContent?: string;
  viewContext?: DrawingViewContextValue | null;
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
  viewContext,
}: DrawingPreviewProps) {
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
      const endpoints = viewContext?.endpoints;
      if (!endpoints) throw new Error("Drawing preview endpoints unavailable");
      const svg = await getDrawingSvgPreview(
        (p) =>
          endpoints.queries
            .read_drawing({ path: p })
            .then(expectSuccess),
        path,
        { findLinkTarget: viewContext?.findLinkTarget },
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
