import { useContext, useEffect, useMemo } from "react";
import {
  emitPreviewEvent,
  pickFocus,
  type PreviewAlign,
  type PreviewSize,
  type PreviewVariant,
} from "@workspace/ui/components/preview";
import {
  VendorHighlightedText as HighlightedText,
  VendorIcon as Icon,
  VendorPreviewFrame as PreviewFrame,
} from "../lib/vendorUi";
import { CanvasContext } from "../lib/CanvasContext";
import type { CanvasViewContextValue } from "../lib/canvasViewContext";
import { useCanvasNoteLines } from "../hooks/useCanvasNoteLines";
import { resolveCanvasColor } from "../lib/colors";
import {
  buildCanvasPreviewScene,
  canvasNodeLabel,
  selectCanvasNoteTargets,
  type CanvasPreviewScene,
} from "../lib/preview-scene";
import type { CanvasDocument, CanvasNode } from "../types";
import { CanvasPreviewStage } from "./CanvasPreviewStage";

const MIN_MAP_DIM = 120;
const MAP_DIM_STEP = 16;

function quantizeMapDim(value: number): number {
  return Math.max(MIN_MAP_DIM, Math.round(value / MAP_DIM_STEP) * MAP_DIM_STEP);
}

function resolveCanvasBox(
  size: PreviewSize | null,
  variant: PreviewVariant,
): PreviewSize {
  if (!size) {
    return variant === "compact"
      ? { width: 320, height: 220 }
      : { width: 480, height: 280 };
  }
  return {
    width: quantizeMapDim(size.width),
    height: quantizeMapDim(size.height),
  };
}

type CanvasPreviewServices = Pick<
  CanvasViewContextValue,
  "findLinkTarget" | "resolveAsset" | "readPreviewText"
>;

function nodeKindIcon(node: CanvasNode) {
  switch (node.type) {
    case "file":
      return "file-text" as const;
    case "link":
      return "link" as const;
    case "group":
      return "folder" as const;
    case "text":
      return "artboard" as const;
  }
}

function resolveNoteTargetPath(
  services: CanvasPreviewServices | null,
  filePath: string,
): string | null {
  if (!filePath) return null;
  const resolved = services?.findLinkTarget?.(filePath);
  if (resolved?.type === "folder") return null;
  if (resolved?.type === "note") return resolved.path;
  return filePath;
}

function CanvasPreviewStageHost({
  doc,
  size,
  variant,
  align,
  focusId,
  query,
  services,
}: {
  doc: CanvasDocument;
  size: PreviewSize | null;
  variant: PreviewVariant;
  align?: PreviewAlign;
  focusId: string | null;
  query: string;
  services: CanvasPreviewServices | null;
}) {
  const box = resolveCanvasBox(size, variant);
  const scene: CanvasPreviewScene | null = useMemo(
    () =>
      buildCanvasPreviewScene(doc, {
        width: box.width,
        height: box.height,
        focusId,
      }),
    [doc, box.width, box.height, focusId],
  );

  const targets = useMemo(
    () =>
      scene
        ? selectCanvasNoteTargets(scene, variant, (filePath) =>
            resolveNoteTargetPath(services, filePath),
          )
        : [],
    [scene, variant, services],
  );

  const noteLines = useCanvasNoteLines(targets, services);

  if (!scene) return null;
  return (
    <CanvasPreviewStage
      scene={scene}
      resolveAsset={services?.resolveAsset}
      noteLinesByFile={noteLines}
      query={query}
      variant={variant}
      align={align}
    />
  );
}

export interface CanvasPreviewProps {
  path?: string;
  variant?: PreviewVariant;
  align?: PreviewAlign;
  query?: string;
  matchText?: string;
  /** Raw `.canvas` JSON, loaded once by the shell (search store). */
  rawContent?: string | null;
  viewContext?: CanvasPreviewServices | null;
}

/**
 * Canvas preview for `.canvas` files in both folder base thumbnails (`compact`)
 * and the search preview (`full`).
 *
 * Renders the document's geometry and node content through
 * `buildCanvasPreviewScene` and `CanvasPreviewStage`, loading bounded excerpts
 * for legible linked `.md` nodes via the injected read service.
 */
export function CanvasPreview({
  path,
  variant = "full",
  align,
  query = "",
  matchText,
  rawContent,
  viewContext,
}: CanvasPreviewProps) {
  const context = useContext(CanvasContext);
  const services = viewContext ?? context?.viewContext ?? null;
  const { doc, error } = useMemo(() => {
    if (rawContent === undefined) {
      return {
        doc: null as CanvasDocument | null,
        error: null as string | null,
      };
    }
    if (rawContent === null || rawContent.trim() === "") {
      return { doc: null, error: "Empty canvas board." };
    }
    try {
      return { doc: JSON.parse(rawContent) as CanvasDocument, error: null };
    } catch {
      return { doc: null, error: "Failed to read canvas document." };
    }
  }, [rawContent]);
  const loading = rawContent === undefined;

  useEffect(() => {
    if (!loading && path) {
      emitPreviewEvent({
        stage: "settled",
        path,
        viewType: "canvas",
        variant,
      });
    }
  }, [loading, path, variant]);

  // Which node carried the hit. The index stores one flattened line per node
  // text/label/file/subpath/url, so every form is a candidate field.
  const matchedNodeId = useMemo(
    () =>
      pickFocus(
        (doc?.nodes ?? []).map((node) => ({
          id: node.id,
          fields:
            node.type === "text"
              ? node.text.split("\n")
              : node.type === "file"
                ? [node.file, node.subpath ?? ""]
                : node.type === "link"
                  ? [node.url]
                  : [node.label ?? ""],
        })),
        { matchText, query },
      ),
    [doc, matchText, query],
  );

  if (loading) {
    if (variant === "compact") {
      return (
        <div className="flex h-full w-full items-center justify-center p-3 text-[var(--sat-text-muted)]">
          <Icon name="artboard" className="size-6 animate-pulse opacity-40" />
        </div>
      );
    }
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <Icon name="artboard" className="size-8 animate-pulse opacity-50" />
        <span className="sat-type-compact">Loading canvas preview…</span>
      </div>
    );
  }

  const nodes = doc?.nodes ?? [];

  if (error || !doc || nodes.length === 0) {
    if (variant === "compact") {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-3 text-[var(--sat-text-faint)]">
          <Icon name="artboard-off" className="size-6 opacity-40" />
          <span className="sat-type-micro">Empty canvas</span>
        </div>
      );
    }
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <Icon name="artboard-off" className="size-8 opacity-40" />
        <span className="sat-type-compact">{error ?? "Empty canvas board."}</span>
      </div>
    );
  }

  const matchedNode =
    variant === "full" && matchedNodeId
      ? nodes.find((node) => node.id === matchedNodeId)
      : undefined;
  const matchedLabel = matchedNode ? canvasNodeLabel(matchedNode, 240) : "";
  const matchedAccent = matchedNode?.color
    ? resolveCanvasColor(matchedNode.color)
    : null;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <PreviewFrame
        fit="contain"
        variant={variant}
        align={align}
        padding="none"
        className="min-h-0 flex-1"
      >
        {(size) => (
          <CanvasPreviewStageHost
            doc={doc}
            size={size}
            variant={variant}
            align={align}
            focusId={variant === "full" ? matchedNodeId : null}
            query={variant === "full" ? query : ""}
            services={services}
          />
        )}
      </PreviewFrame>
      {variant === "full" && matchedNode && matchedLabel && (
        <div className="flex shrink-0 items-start gap-2 border-t border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-2">
          <Icon
            name={nodeKindIcon(matchedNode)}
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--sat-text-muted)]"
          />
          {matchedAccent && (
            <span
              aria-hidden="true"
              className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: matchedAccent }}
            />
          )}
          <p className="line-clamp-2 min-w-0 flex-1 sat-type-label leading-relaxed text-[var(--sat-text-secondary)]">
            <HighlightedText text={matchedLabel} query={query} />
          </p>
        </div>
      )}
    </div>
  );
}
