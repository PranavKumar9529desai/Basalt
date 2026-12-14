import {
  createElement,
  Suspense,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Icon, resolveIcon } from "@workspace/ui/components/icons";
import {
  buildLoadedPreview,
  classifyPreviewEntry,
  getCachedDocumentPreview,
  loadDocumentPreview,
  previewCacheKey,
  type AssetBadgeDescriptor,
  type AssetBadgeKind,
  type LoadedDocumentPreview,
} from "../lib/preview-cache";
import { emitPreviewEvent } from "../lib/preview-trace";
import { previewRegistry } from "../registry/preview-registry";
import { getViewServices, useViewServices } from "../services/index";
import type { DocumentKind } from "../types/entry";
import type { PreviewAlign, PreviewVariant } from "../types/preview";
import { PreviewFrame } from "./PreviewFrame";

const DEFAULT_FILE_ICON = resolveIcon("file-text")!;

const BADGE_ICON_NAMES: Record<Exclude<AssetBadgeKind, "canvas" | "base">, string> = {
  pdf: "file-text",
  image: "photo",
  asset: "paperclip",
  file: "file-text",
};

function badgeIcon(kind: AssetBadgeKind) {
  if (kind === "canvas" || kind === "base") {
    return (
      (getViewServices()?.views?.get(kind)?.icon as
        | typeof DEFAULT_FILE_ICON
        | undefined) ?? DEFAULT_FILE_ICON
    );
  }
  return resolveIcon(BADGE_ICON_NAMES[kind]) ?? DEFAULT_FILE_ICON;
}

function EmptyNotePlaceholder({ variant }: { variant: PreviewVariant }) {
  if (variant === "full") {
    return (
      <div
        data-note-preview="empty"
        className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]"
      >
        <Icon name="file-text" className="size-8 opacity-40" />
        <span className="sat-type-compact">Empty note</span>
      </div>
    );
  }
  return (
    <div
      data-note-preview="empty"
      className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-4 text-[var(--sat-text-faint)]"
    >
      <Icon name="file-text" className="size-6 opacity-40" />
      <span className="sat-type-micro">Empty note</span>
    </div>
  );
}

function StaticKindPlaceholder({
  viewType,
  label,
}: {
  viewType: string;
  label: string;
}) {
  const services = useViewServices();
  const IconComponent =
    (services.views?.get(viewType)?.icon as
      | typeof DEFAULT_FILE_ICON
      | undefined) ?? DEFAULT_FILE_ICON;
  return (
    <div
      data-note-preview={viewType}
      className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-4 text-[var(--sat-text-muted)]"
    >
      {createElement(IconComponent, { className: "size-6 opacity-50", size: 24 })}
      <span className="sat-type-micro">{label}</span>
    </div>
  );
}

function AssetBadgePlaceholder({ badge }: { badge: AssetBadgeDescriptor }) {
  const IconComponent = badgeIcon(badge.kind);
  return (
    <div
      data-note-preview={badge.kind}
      data-asset-badge={badge.kind}
      className="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-[var(--sat-text-muted)]"
    >
      {createElement(IconComponent, { className: "size-6 opacity-60", size: 24 })}
      <span
        data-asset-extension=""
        className="rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1.5 py-0.5 sat-type-micro font-semibold text-[var(--sat-text-secondary)]"
      >
        {badge.label}
      </span>
    </div>
  );
}

function LoadingPlaceholder({ variant }: { variant: PreviewVariant }) {
  if (variant === "full") {
    return (
      <div
        data-note-preview="loading"
        className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]"
      >
        <Icon name="file-search" className="size-8 animate-pulse opacity-50" />
        <span className="sat-type-compact">Loading preview…</span>
      </div>
    );
  }
  return (
    <div
      data-note-preview="loading"
      className="flex h-full w-full flex-col gap-2 p-3 opacity-40"
    >
      <div className="h-2.5 w-3/4 rounded bg-[var(--sat-surface-3)]" />
      <div className="h-2 w-full rounded bg-[var(--sat-surface-3)]" />
      <div className="h-2 w-5/6 rounded bg-[var(--sat-surface-3)]" />
    </div>
  );
}

export interface DocumentPreviewFocus {
  query?: string;
  matchLine?: number;
  matchText?: string;
}

export interface DocumentPreviewMarkdownProps {
  path: string;
  doc: string;
  cacheKey: string;
  variant: PreviewVariant;
}

export interface DocumentPreviewProps {
  path: string;
  variant?: PreviewVariant;
  align?: PreviewAlign;
  leafKind?: DocumentKind | null;
  version?: string;
  rawContent?: string | null;
  coverImageSrc?: string;
  focus?: DocumentPreviewFocus;
  renderMarkdown?: (props: DocumentPreviewMarkdownProps) => ReactNode;
}

/**
 * Single read-only preview surface for any vault entry across Search, Folder
 * Bases, and future hover previews. Owns classification, caching, and adapter
 * dispatch so document types behave consistently everywhere.
 */
export function DocumentPreview({
  path,
  variant = "compact",
  align,
  leafKind,
  version,
  rawContent,
  coverImageSrc,
  focus,
  renderMarkdown,
}: DocumentPreviewProps) {
  const services = useViewServices();
  const classification = useMemo(
    () => classifyPreviewEntry(path, leafKind),
    [path, leafKind],
  );
  const cacheKey = previewCacheKey(path, version);

  const callerLoaded = useMemo<LoadedDocumentPreview | null>(() => {
    if (rawContent === undefined || rawContent === null) return null;
    if (classification.kind !== "document") return null;
    return buildLoadedPreview(classification.viewType, rawContent);
  }, [rawContent, classification]);

  const [asyncLoaded, setAsyncLoaded] = useState<{
    key: string;
    value: LoadedDocumentPreview;
  } | null>(() => {
    const cached = getCachedDocumentPreview(cacheKey);
    return cached ? { key: cacheKey, value: cached } : null;
  });

  useEffect(() => {
    if (coverImageSrc || classification.kind !== "document" || callerLoaded) {
      return;
    }
    const cached = getCachedDocumentPreview(cacheKey);
    if (cached) {
      emitPreviewEvent({
        stage: "load",
        path,
        viewType: cached.viewType,
        variant,
        cached: true,
        bytes: cached.rawContent.length,
      });
      setAsyncLoaded({ key: cacheKey, value: cached });
      return;
    }
    if (classification.viewType === "drawing") {
      setAsyncLoaded({ key: cacheKey, value: buildLoadedPreview("drawing", "") });
      return;
    }
    let cancelled = false;
    const t0 = performance.now();
    void loadDocumentPreview({ path, version, leafKind, services }).then(
      (result) => {
        if (!cancelled) {
          emitPreviewEvent({
            stage: "load",
            path,
            viewType: result.viewType,
            variant,
            cached: false,
            durationMs: performance.now() - t0,
            bytes: result.rawContent.length,
          });
          setAsyncLoaded({ key: cacheKey, value: result });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [
    path,
    version,
    leafKind,
    cacheKey,
    coverImageSrc,
    classification,
    callerLoaded,
    services,
    variant,
  ]);

  if (coverImageSrc) {
    return (
      <div data-note-preview="cover" className="h-full w-full overflow-hidden">
        <PreviewFrame fit="cover" variant={variant} align={align}>
          <img src={coverImageSrc} alt="" loading="lazy" />
        </PreviewFrame>
      </div>
    );
  }

  if (classification.kind === "image") {
    const assetSrc = services?.resolveAsset?.(path);
    if (!assetSrc) {
      return (
        <AssetBadgePlaceholder
          badge={{ kind: "image", label: classification.label }}
        />
      );
    }
    return (
      <div
        data-note-preview="image"
        className="h-full w-full overflow-hidden"
      >
        <PreviewFrame fit="cover" variant={variant} align={align}>
          <img
            src={assetSrc}
            alt=""
            loading="lazy"
            decoding="async"
            onLoad={() =>
              emitPreviewEvent({
                stage: "settled",
                path,
                viewType: "image",
                variant,
              })
            }
            onError={() =>
              emitPreviewEvent({
                stage: "settled",
                path,
                viewType: "image",
                variant,
                reason: "error",
              })
            }
          />
        </PreviewFrame>
      </div>
    );
  }

  if (classification.kind === "badge") {
    return <AssetBadgePlaceholder badge={classification.badge} />;
  }

  const resolvedAsync =
    asyncLoaded?.key === cacheKey
      ? asyncLoaded.value
      : (getCachedDocumentPreview(cacheKey) ?? null);
  const loaded = callerLoaded ?? resolvedAsync;
  if (!loaded) {
    return <LoadingPlaceholder variant={variant} />;
  }

  const customPreview = previewRegistry.get(loaded.viewType);
  if (customPreview) {
    const CustomComponent = customPreview.component;
    return (
      <div
        data-note-preview={loaded.viewType}
        className="h-full w-full overflow-hidden"
      >
        <Suspense
          fallback={
            <StaticKindPlaceholder viewType={loaded.viewType} label="Loading…" />
          }
        >
          <CustomComponent
            key={path}
            path={path}
            variant={variant}
            align={align}
            version={version}
            query={focus?.query}
            matchLine={focus?.matchLine}
            matchText={focus?.matchText}
            rawContent={loaded.rawContent}
          />
        </Suspense>
      </div>
    );
  }

  if (loaded.isEmpty) {
    return <EmptyNotePlaceholder variant={variant} />;
  }

  const doc = variant === "compact" ? loaded.truncatedBody : loaded.rawContent;
  if (renderMarkdown) {
    return <>{renderMarkdown({ path, doc, cacheKey, variant })}</>;
  }

  return (
    <pre
      data-note-preview="markdown"
      className="h-full w-full overflow-hidden whitespace-pre-wrap p-3 sat-type-micro text-[var(--sat-text-secondary)]"
    >
      {doc}
    </pre>
  );
}
