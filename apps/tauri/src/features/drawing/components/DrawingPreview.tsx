import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { detectTheme, getDrawingSvgPreview } from "../lib/export";
import { IconPencil, IconPhotoOff } from "@tabler/icons-react";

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
export function DrawingPreview({ path, matchText }: DrawingPreviewProps) {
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

  const cacheKey = `${themeMode}:${path}`;
  const [svgHtml, setSvgHtml] = useState<string | null>(
    () => previewCache.get(cacheKey) ?? null,
  );
  const [loading, setLoading] = useState<boolean>(
    () => !previewCache.has(cacheKey),
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const currentKey = `${themeMode}:${path}`;
    const cached = previewCache.get(currentKey);
    if (cached) {
      setSvgHtml(cached);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    const timer = setTimeout(() => {
      getDrawingSvgPreview(
        (p) => invoke<{ data_json: string }>("read_drawing", { path: p }),
        path,
      )
        .then((svg) => {
          if (cancelled) return;
          if (!svg) {
            setError("Empty drawing or no visible elements.");
            setSvgHtml(null);
          } else {
            previewCache.set(currentKey, svg);
            if (previewCache.size > 50) {
              const firstKey = previewCache.keys().next().value;
              if (firstKey) previewCache.delete(firstKey);
            }
            setSvgHtml(svg);
          }
          setLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          console.error("[DrawingPreview] Failed to render SVG preview:", err);
          setError("Failed to load drawing preview.");
          setLoading(false);
        });
    }, 60);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [path, themeMode]);

  if (loading) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <IconPencil className="size-8 animate-pulse opacity-50" />
        <span className="text-xs">Rendering drawing preview…</span>
      </div>
    );
  }

  if (error || !svgHtml) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <IconPhotoOff className="size-8 opacity-40" />
        <span className="text-xs">{error ?? "No preview available"}</span>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--sat-surface-1)]">
      <div className="flex shrink-0 items-center justify-between border-b border-[var(--sat-layout-border)] px-3 py-1.5 text-[11px] text-[var(--sat-text-muted)] bg-[var(--sat-surface-2)]">
        <div className="flex items-center gap-1.5 font-medium">
          <IconPencil size={13} className="text-[var(--sat-accent-primary)]" />
          <span>Excalidraw Vector Preview</span>
        </div>
        <div className="flex items-center gap-2">
          {matchText && (
            <div className="flex items-center gap-1 max-w-[260px] truncate text-[10px] bg-[var(--sat-surface-3)] px-2 py-0.5 rounded border border-[var(--sat-layout-border)] text-[var(--sat-text-secondary)]">
              <span className="text-[var(--sat-text-muted)]">Matched:</span>
              <span className="font-semibold text-[var(--sat-text-primary)] truncate">
                {matchText}
              </span>
            </div>
          )}
          <span className="text-[10px] opacity-75">Auto-scaled</span>
        </div>
      </div>
      <div
        className="flex flex-1 items-center justify-center overflow-hidden p-4 [&>svg]:max-h-full [&>svg]:max-w-full [&>svg]:h-auto [&>svg]:w-auto"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: svgHtml }}
      />
    </div>
  );
}
