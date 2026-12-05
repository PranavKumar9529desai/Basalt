import { Icon } from "@workspace/ui/components/icons";
import { useMemo } from "react";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import {
  pickFocus,
  PreviewFrame,
  type PreviewAlign,
  type PreviewSize,
  type PreviewVariant,
} from "@workspace/views";
import { buildCanvasPreviewMap, canvasNodeLabel } from "../lib/preview-map";
import type { CanvasDocument } from "../types";
import { CanvasPreviewMap } from "./CanvasPreviewMap";

const MIN_MAP_DIM = 120;
const MAP_DIM_STEP = 16;

function quantizeMapDim(value: number): number {
  return Math.max(MIN_MAP_DIM, Math.round(value / MAP_DIM_STEP) * MAP_DIM_STEP);
}

function resolveCanvasMapBox(
  size: PreviewSize | null,
  variant: PreviewVariant,
): PreviewSize {
  if (!size) {
    return variant === "compact"
      ? { width: 320, height: 320 }
      : { width: 480, height: 240 };
  }
  return {
    width: quantizeMapDim(size.width),
    height: quantizeMapDim(size.height),
  };
}

export interface CanvasPreviewProps {
  variant?: PreviewVariant;
  align?: PreviewAlign;
  query?: string;
  matchText?: string;
  /** Raw `.canvas` JSON, loaded once by the shell (search store). */
  rawContent?: string | null;
}

/**
 * Canvas preview for `.canvas` files in the search pane. Renders the document's
 * own geometry through `buildCanvasPreviewMap` — the same edge routing the leaf
 * — instead of a second, hand-drawn topology. No IPC: the shell already loaded
 * the file text (`rawContent`), so this parse is synchronous and free.
 *
 * The map already draws each card's label and every connection, so the pane
 * stops there: no pill switcher, no inspector card, no connection list — those
 * repeat what the geometry shows and are editor chrome, not a preview.
 */
export function CanvasPreview({
  variant = "full",
  align,
  query = "",
  matchText,
  rawContent,
}: CanvasPreviewProps) {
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

  // Which card carried the hit. The index stores one flattened line per node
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

  // At fit scale the map's in-node labels drop below the legibility floor, so
  // the matched card's text is restated once — content, not a second header.
  const matchedNode =
    variant === "full" && matchedNodeId
      ? nodes.find((node) => node.id === matchedNodeId)
      : undefined;
  const matchedLabel = matchedNode ? canvasNodeLabel(matchedNode, 240) : "";

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <PreviewFrame
        fit="contain"
        variant={variant}
        align={align}
        padding={variant === "compact" ? "compact" : "none"}
        className="min-h-0 flex-1"
      >
        {(size) => {
          const map = buildCanvasPreviewMap(doc, {
            ...resolveCanvasMapBox(size, variant),
            focusId: variant === "full" ? matchedNodeId : null,
          });
          return map ? <CanvasPreviewMap map={map} /> : null;
        }}
      </PreviewFrame>
      {variant === "full" && matchedLabel && (
        <div className="shrink-0 border-t border-[var(--sat-layout-border)] px-3 py-2">
          <p className="line-clamp-2 sat-type-label leading-relaxed text-[var(--sat-text-secondary)]">
            <HighlightedText text={matchedLabel} query={query} />
          </p>
        </div>
      )}
    </div>
  );
}
