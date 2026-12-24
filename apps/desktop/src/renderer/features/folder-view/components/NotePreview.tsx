import { useEffect, useRef, useState } from "react";
import { getViewServices, type DocumentKind, type PreviewAlign } from "@workspace/views";
import { DocumentPreview, PreviewFrame } from "@workspace/views/react";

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

function MarkdownThumbnailHost({
  doc,
  path,
  cacheKey,
  cardWidth,
  align,
}: {
  doc: string;
  path: string;
  cacheKey: string;
  cardWidth: number;
  align?: PreviewAlign;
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
      sourcePath: path,
      resolveAsset: services?.resolveAsset,
      getDrawingSvg: services?.getDrawingSvg,
      resolveLinkTargetKind: services?.findLinkTarget
        ? (target, sourcePath) =>
            services.findLinkTarget(target, sourcePath)?.type ?? "unresolved"
        : undefined,
      findLinkTarget: services?.findLinkTarget,
      readNoteText: services?.readPreviewText
        ? (target) => services.readPreviewText!(target).catch(() => null)
        : undefined,
      isMermaidTrusted: services?.isMermaidTrusted,
      trustMermaidVault: services?.trustMermaidVault,
    });
  }, [mod, doc, path, cacheKey]);

  return (
    <PreviewFrame
      fit="page"
      variant="compact"
      widthHint={cardWidth}
      align={align}
    >
      <div
        ref={hostRef}
        data-note-preview="markdown"
        className="h-full w-full overflow-hidden text-[var(--sat-text-primary)]"
      />
    </PreviewFrame>
  );
}

export interface NotePreviewProps {
  path: string;
  mtime: string;
  cardWidth: number;
  align?: PreviewAlign;
  leafKind?: DocumentKind | null;
  coverImageSrc?: string;
}

export function NotePreview({
  path,
  mtime,
  cardWidth,
  align,
  leafKind,
  coverImageSrc,
}: NotePreviewProps) {
  return (
    <DocumentPreview
      path={path}
      variant="compact"
      align={align}
      leafKind={leafKind}
      version={mtime}
      coverImageSrc={coverImageSrc}
      renderMarkdown={({ doc, cacheKey }) => (
        <MarkdownThumbnailHost
          doc={doc}
          path={path}
          cacheKey={cacheKey}
          cardWidth={cardWidth}
          align={align}
        />
      )}
    />
  );
}
