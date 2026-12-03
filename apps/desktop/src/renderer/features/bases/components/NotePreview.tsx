import {
  createElement,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon, resolveIcon } from "@workspace/ui/components/icons";
import { getViewServices, previewRegistry, viewRegistry } from "@workspace/views";
import {
  assetPreviewForPath,
  type AssetBadgeDescriptor,
  type AssetBadgeKind,
} from "../lib/assetPreview";
import {
  getCachedCardPreview,
  loadCardPreview,
  previewCacheKey,
  type LoadedCardPreview,
} from "../lib/previewCache";

const PREVIEW_VIRTUAL_WIDTH = 640;
const DEFAULT_CARD_WIDTH = 220;
const DEFAULT_FILE_ICON = resolveIcon("file-text")!;

const BADGE_ICON_NAMES: Record<Exclude<AssetBadgeKind, "canvas" | "base">, string> = {
  pdf: "file-text",
  image: "photo",
  asset: "paperclip",
  file: "file-text",
};

function badgeIcon(kind: AssetBadgeKind) {
  if (kind === "canvas" || kind === "base") {
    return viewRegistry.get(kind)?.icon ?? DEFAULT_FILE_ICON;
  }
  return resolveIcon(BADGE_ICON_NAMES[kind]) ?? DEFAULT_FILE_ICON;
}

type MarkdownThumbnailModule = typeof import("../lib/markdownThumbnail");
let loadedMarkdownModule: MarkdownThumbnailModule | null = null;
let markdownModulePromise: Promise<MarkdownThumbnailModule> | null = null;

function loadMarkdownThumbnailModule(): Promise<MarkdownThumbnailModule> {
  if (loadedMarkdownModule) return Promise.resolve(loadedMarkdownModule);
  markdownModulePromise ??= import("../lib/markdownThumbnail").then((mod) => {
    loadedMarkdownModule = mod;
    return mod;
  });
  return markdownModulePromise;
}

function ScaledFrame({
  cardWidth,
  children,
}: {
  cardWidth: number;
  children: React.ReactNode;
}) {
  const effectiveWidth = Math.max(80, (cardWidth || DEFAULT_CARD_WIDTH) - 2);
  const scale = effectiveWidth / PREVIEW_VIRTUAL_WIDTH;
  const virtualHeight = Math.max(480, Math.ceil((effectiveWidth * 1.2) / scale));

  return (
    <div
      data-scaled-preview="true"
      className="pointer-events-none select-none overflow-hidden"
      style={{
        width: PREVIEW_VIRTUAL_WIDTH,
        height: virtualHeight,
        transform: `scale(${scale})`,
        transformOrigin: "top left",
      }}
    >
      {children}
    </div>
  );
}

function MarkdownThumbnailHost({
  doc,
  cacheKey,
  cardWidth,
}: {
  doc: string;
  cacheKey: string;
  cardWidth: number;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [mod, setMod] = useState<MarkdownThumbnailModule | null>(
    () => loadedMarkdownModule,
  );

  useEffect(() => {
    if (mod) return;
    let cancelled = false;
    void loadMarkdownThumbnailModule().then((loaded) => {
      if (!cancelled) setMod(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [mod]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || !mod) return;
    const services = getViewServices();
    return mod.mountMarkdownThumbnail(el, {
      doc,
      cacheKey,
      resolveAsset: services?.resolveAsset,
      resolveLinkTargetKind: services?.findLinkTarget
        ? (target) => services.findLinkTarget(target)?.type ?? "unresolved"
        : undefined,
    });
  }, [mod, doc, cacheKey]);

  return (
    <ScaledFrame cardWidth={cardWidth}>
      <div
        ref={hostRef}
        data-note-preview="markdown"
        className="h-full w-full overflow-hidden text-[var(--sat-text-primary)]"
      />
    </ScaledFrame>
  );
}

function EmptyNotePlaceholder() {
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
  const IconComponent = viewRegistry.get(viewType)?.icon ?? DEFAULT_FILE_ICON;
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
      className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[var(--sat-surface-1)] p-3 text-[var(--sat-text-muted)]"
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

export interface NotePreviewProps {
  path: string;
  mtime: string;
  cardWidth: number;
  coverImageSrc?: string;
}

export function NotePreview({
  path,
  mtime,
  cardWidth,
  coverImageSrc,
}: NotePreviewProps) {
  const assetPreview = useMemo(() => assetPreviewForPath(path), [path]);
  const cacheKey = previewCacheKey(path, mtime);
  const [loaded, setLoaded] = useState<LoadedCardPreview | null>(
    () => getCachedCardPreview(cacheKey) ?? null,
  );

  useEffect(() => {
    if (coverImageSrc || assetPreview) return;
    const cached = getCachedCardPreview(cacheKey);
    if (cached) {
      setLoaded(cached);
      return;
    }
    let cancelled = false;
    void loadCardPreview(path, mtime).then((result) => {
      if (!cancelled) setLoaded(result);
    });
    return () => {
      cancelled = true;
    };
  }, [path, mtime, cacheKey, coverImageSrc, assetPreview]);

  if (coverImageSrc) {
    return (
      <div data-note-preview="cover" className="h-full w-full overflow-hidden">
        <img
          src={coverImageSrc}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
        />
      </div>
    );
  }

  if (assetPreview?.kind === "image") {
    const assetSrc = getViewServices()?.resolveAsset?.(path);
    if (!assetSrc) {
      return (
        <AssetBadgePlaceholder
          badge={{ kind: "image", label: assetPreview.label }}
        />
      );
    }
    return (
      <div
        data-note-preview="image"
        className="h-full w-full overflow-hidden bg-[var(--sat-surface-1)]"
      >
        <img
          src={assetSrc}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
          decoding="async"
        />
      </div>
    );
  }

  if (assetPreview?.kind === "badge") {
    return <AssetBadgePlaceholder badge={assetPreview.badge} />;
  }

  if (!loaded) {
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

  const customPreview = previewRegistry.get(loaded.viewType);
  if (customPreview) {
    const CustomComponent = customPreview.component;
    return (
      <ScaledFrame cardWidth={cardWidth}>
        <div
          data-note-preview={loaded.viewType}
          className="h-full w-full overflow-hidden bg-[var(--sat-surface-1)]"
        >
          <Suspense
            fallback={<StaticKindPlaceholder viewType={loaded.viewType} label="Loading…" />}
          >
            <CustomComponent path={path} rawContent={loaded.rawContent} />
          </Suspense>
        </div>
      </ScaledFrame>
    );
  }

  if (loaded.isEmpty) {
    return <EmptyNotePlaceholder />;
  }

  return (
    <MarkdownThumbnailHost
      doc={loaded.truncatedBody}
      cacheKey={cacheKey}
      cardWidth={cardWidth}
    />
  );
}
