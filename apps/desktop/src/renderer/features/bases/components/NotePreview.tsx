import { useEffect, useRef, useState } from "react";
import {
  DocumentPreview,
  getViewServices,
  type DocumentKind,
} from "@workspace/views";

const PREVIEW_VIRTUAL_WIDTH = 640;
const DEFAULT_CARD_WIDTH = 220;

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
      getDrawingSvg: services?.getDrawingSvg,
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

export interface NotePreviewProps {
  path: string;
  mtime: string;
  cardWidth: number;
  leafKind?: DocumentKind | null;
  coverImageSrc?: string;
}

export function NotePreview({
  path,
  mtime,
  cardWidth,
  leafKind,
  coverImageSrc,
}: NotePreviewProps) {
  return (
    <DocumentPreview
      path={path}
      variant="compact"
      leafKind={leafKind}
      version={mtime}
      coverImageSrc={coverImageSrc}
      renderMarkdown={({ doc, cacheKey }) => (
        <MarkdownThumbnailHost doc={doc} cacheKey={cacheKey} cardWidth={cardWidth} />
      )}
    />
  );
}
