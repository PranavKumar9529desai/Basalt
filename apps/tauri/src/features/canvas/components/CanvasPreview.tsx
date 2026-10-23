import { useEffect, useMemo, useState } from "react";
import {
  IconArrowLeft,
  IconArrowRight,
  IconArtboard,
  IconArtboardOff,
  IconFileText,
  IconLink,
  IconFolder,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { cn } from "@workspace/ui/lib/utils";
import { buildCanvasPreviewMap } from "../lib/preview-map";
import type { CanvasDocument, CanvasNode } from "../types";

/**
 * Nominal pane box used to fit the map and to normalise stroke widths. The SVG
 * scales itself (`preserveAspectRatio`), so a few px of drift only changes
 * stroke weight by the same ratio.
 */
const SCENE_BOX = { width: 480, height: 240 };

export interface CanvasPreviewProps {
  query?: string;
  matchText?: string;
  /** Raw `.canvas` JSON, loaded once by the shell (search store). */
  rawContent?: string | null;
}

function getNodeLabel(node: CanvasNode): string {
  switch (node.type) {
    case "text": {
      const firstLine = node.text.trim().split("\n")[0] || "Empty card";
      return firstLine.slice(0, 36);
    }
    case "file":
      return node.file.split("/").pop() || node.file;
    case "link":
      return node.url;
    case "group":
      return node.label || "Group";
    default:
      return "Card";
  }
}

/**
 * Canvas preview for `.canvas` files in the search pane. Renders the document's
 * own geometry through `buildCanvasScene` — the same edge routing the leaf uses
 * — instead of a second, hand-drawn topology. No IPC: the shell already loaded
 * the file text (`rawContent`), so this parse is synchronous and free.
 */
export function CanvasPreview({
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
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);



  // Identify which node carried the search match. Prefer an exact line match —
  // the index flattens card text one line at a time — and fall back to a
  // substring scan before selecting the first card.
  const matchedNodeId = useMemo(() => {
    const nodes = doc?.nodes ?? [];
    if (nodes.length === 0) return null;
    const target = (matchText || "").trim().toLowerCase();
    const q = (query || "").trim().toLowerCase();
    if (!target && !q) return nodes[0]?.id ?? null;

    const fields = (node: CanvasNode): string[] => {
      const raw =
        node.type === "text"
          ? node.text.split("\n")
          : node.type === "file"
            ? [node.file, node.subpath ?? ""]
            : node.type === "link"
              ? [node.url]
              : [node.label ?? ""];
      return raw.map((s) => s.trim().toLowerCase()).filter(Boolean);
    };
    const nodeExact = nodes.find((node) =>
      fields(node).some(
        (line) =>
          (target.length > 0 && line === target) || (q.length > 0 && line === q),
      ),
    );
    if (nodeExact) return nodeExact.id;

    const nodeLoose = nodes.find((node) =>
      fields(node).some(
        (line) =>
          (target.length > 0 && line.includes(target)) ||
          (q.length > 0 && line.includes(q)),
      ),
    );
    return nodeLoose?.id ?? nodes[0]?.id ?? null;
  }, [doc, matchText, query]);

  useEffect(() => {
    if (matchedNodeId) {
      setSelectedNodeId(matchedNodeId);
    }
  }, [matchedNodeId]);

  if (loading) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <IconArtboard className="size-8 animate-pulse opacity-50" />
        <span className="text-xs">Loading canvas preview…</span>
      </div>
    );
  }

  const nodes = doc?.nodes ?? [];
  const edges = doc?.edges ?? [];

  if (error || !doc || nodes.length === 0) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <IconArtboardOff className="size-8 opacity-40" />
        <span className="text-xs">{error ?? "Empty canvas board."}</span>
      </div>
    );
  }

  const currentNode = nodes.find((n) => n.id === selectedNodeId) ?? nodes[0];
  const incomingEdges = edges.filter((e) => e.toNode === currentNode.id);
  const outgoingEdges = edges.filter((e) => e.fromNode === currentNode.id);

  // One derivation for every non-interactive surface: the document's geometry,
  // routed by the leaf's own edge math (`lib/preview-map` → `lib/bezier`).
  const map = buildCanvasPreviewMap(doc, {
    ...SCENE_BOX,
    focusId: currentNode.id,
  });

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--sat-surface-1)]">
      {/* Header bar */}
      <div className="flex shrink-0 items-center justify-between border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1.5 text-[11px] text-[var(--sat-text-muted)]">
        <div className="flex items-center gap-1.5 font-medium">
          <IconArtboard
            size={13}
            className="text-[var(--sat-accent-primary)]"
          />
          <span>Canvas Document</span>
        </div>
        <span className="text-[10px] opacity-75">
          {nodes.length} {nodes.length === 1 ? "card" : "cards"} ·{" "}
          {edges.length} connections
        </span>
      </div>

      {/* Document map: the file's own rectangles, groups, colours and routed
          edges at fit scale. Labels appear only where they stay legible. */}
      {map && (
        <div className="shrink-0 border-b border-[var(--sat-layout-border)] p-2">
          <div className="h-56 w-full overflow-hidden rounded bg-[var(--sat-surface-1)]">
            <svg
              viewBox={`${map.viewBox.x} ${map.viewBox.y} ${map.viewBox.width} ${map.viewBox.height}`}
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full"
            >
              <title>{`Canvas map: ${map.cards} cards, ${map.connections} connections`}</title>
              <defs>
                {map.markers.map((marker) => (
                  <marker
                    key={marker.id}
                    id={marker.id}
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="4"
                    markerHeight="4"
                    markerUnits="strokeWidth"
                    orient="auto"
                  >
                    <path
                      d="M0,0 L10,5 L0,10 z"
                      style={{ fill: marker.color }}
                    />
                  </marker>
                ))}
              </defs>
              {map.rects.map((rect) => (
                <rect
                  key={rect.key}
                  x={rect.x}
                  y={rect.y}
                  width={rect.width}
                  height={rect.height}
                  rx={rect.rx}
                  style={{
                    fill: rect.fill,
                    fillOpacity: rect.fillOpacity,
                    stroke: rect.stroke,
                    strokeWidth: rect.strokeWidth,
                    strokeDasharray: rect.dash,
                  }}
                />
              ))}
              {map.paths.map((path) => (
                <path
                  key={path.key}
                  d={path.d}
                  markerEnd={`url(#${path.markerId})`}
                  style={{
                    fill: "none",
                    stroke: path.stroke,
                    strokeWidth: 2 / map.scale,
                  }}
                />
              ))}
              {map.labels.map((label) => (
                <text
                  key={label.key}
                  x={label.x}
                  y={label.y}
                  fontSize={label.fontSize}
                  style={{ fill: label.fill }}
                >
                  {label.text}
                </text>
              ))}
              {map.focusRect && (
                <rect
                  x={map.focusRect.x}
                  y={map.focusRect.y}
                  width={map.focusRect.width}
                  height={map.focusRect.height}
                  rx={map.focusRect.rx}
                  style={{
                    fill: "none",
                    stroke: map.focusRect.stroke,
                    strokeWidth: map.focusRect.strokeWidth,
                  }}
                />
              )}
            </svg>
          </div>
        </div>
      )}

      {/* Node switcher pills */}
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 py-1.5 no-scrollbar">
        {nodes.map((n) => {
          const isSelected = n.id === currentNode.id;
          const isMatch = n.id === matchedNodeId;
          const label = getNodeLabel(n);

          return (
            <Button
              key={n.id}
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSelectedNodeId(n.id)}
              className={cn(
                "h-6 shrink-0 gap-1.5 rounded px-2 text-[11px] font-normal transition-colors",
                isSelected
                  ? "bg-[var(--sat-surface-2)] font-medium text-[var(--sat-text-primary)] shadow-sm ring-1 ring-[var(--sat-layout-border)]"
                  : "text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-2)]/60 hover:text-[var(--sat-text-primary)]",
              )}
            >
              {n.type === "text" && (
                <IconFileText size={11} className="opacity-60" />
              )}
              {n.type === "file" && (
                <IconFolder size={11} className="opacity-60" />
              )}
              {n.type === "link" && (
                <IconLink size={11} className="opacity-60" />
              )}
              <span className="max-w-[120px] truncate">{label}</span>
              {isMatch && (
                <span
                  className="size-1.5 rounded-full bg-[var(--sat-accent-primary)]"
                  title="Contains search match"
                />
              )}
            </Button>
          );
        })}
      </div>

      {/* Main card preview area */}
      <div className="flex-1 overflow-y-auto p-4 min-h-0 relative">
        <div className="mx-auto max-w-lg flex flex-col gap-3">
          {/* Card container */}
          <div
            className={cn(
              "rounded-xl border p-4 shadow-sm flex flex-col gap-2.5 bg-[var(--sat-surface-2)]",
              currentNode.id === matchedNodeId
                ? "border-[var(--sat-accent-primary)] ring-1 ring-[var(--sat-accent-primary)]/40"
                : "border-[var(--sat-layout-border)]",
            )}
          >
            {/* Card Header & Node Type Badge */}
            <div className="flex items-center justify-between border-b border-[var(--sat-layout-border)]/60 pb-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--sat-text-secondary)]">
                {currentNode.type === "text" && (
                  <IconFileText
                    size={13}
                    className="text-[var(--sat-accent-primary)]"
                  />
                )}
                {currentNode.type === "file" && (
                  <IconFolder
                    size={13}
                    className="text-[var(--sat-accent-primary)]"
                  />
                )}
                {currentNode.type === "link" && (
                  <IconLink
                    size={13}
                    className="text-[var(--sat-accent-primary)]"
                  />
                )}
                <span className="capitalize">{currentNode.type} Card</span>
              </div>
              <span className="text-[10px] text-[var(--sat-text-muted)] tabular-nums">
                {Math.round(currentNode.width)} ×{" "}
                {Math.round(currentNode.height)} px
              </span>
            </div>

            {/* Card Body */}
            {currentNode.type === "text" && (
              <div className="text-xs leading-relaxed text-[var(--sat-text-primary)] whitespace-pre-wrap font-sans selection:bg-[var(--sat-accent-primary)]/30">
                <HighlightedText text={currentNode.text} query={query} />
              </div>
            )}

            {currentNode.type === "file" && (
              <div className="flex items-center gap-2 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-3 text-xs text-[var(--sat-text-primary)]">
                <IconFileText
                  size={16}
                  className="text-[var(--sat-accent-primary)]"
                />
                <span className="font-medium truncate">
                  <HighlightedText text={currentNode.file} query={query} />
                </span>
                {currentNode.subpath && (
                  <span className="text-[11px] text-[var(--sat-text-muted)]">
                    #<HighlightedText text={currentNode.subpath} query={query} />
                  </span>
                )}
              </div>
            )}

            {currentNode.type === "link" && (
              <div className="flex items-center gap-2 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-3 text-xs text-[var(--sat-accent-primary)]">
                <IconLink size={16} />
                <span className="truncate underline">
                  <HighlightedText text={currentNode.url} query={query} />
                </span>
              </div>
            )}

            {currentNode.type === "group" && (
              <div className="text-xs text-[var(--sat-text-secondary)] italic">
                Group container:{" "}
                <HighlightedText
                  text={currentNode.label || "Unnamed group"}
                  query={query}
                />
              </div>
            )}
          </div>

          {/* Connections Section */}
          {(incomingEdges.length > 0 || outgoingEdges.length > 0) && (
            <div className="rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-3 text-xs flex flex-col gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--sat-text-muted)]">
                Card Connections
              </span>

              {incomingEdges.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="flex items-center gap-1 text-[var(--sat-text-muted)]">
                    <IconArrowLeft size={12} /> From:
                  </span>
                  {incomingEdges.map((e) => {
                    const fromN = nodes.find((n) => n.id === e.fromNode);
                    const label = fromN ? getNodeLabel(fromN) : e.fromNode;
                    return (
                      <Button
                        key={e.id}
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedNodeId(e.fromNode)}
                        className="h-5 px-1.5 text-[11px] rounded bg-[var(--sat-surface-2)] text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)]"
                      >
                        {label}
                      </Button>
                    );
                  })}
                </div>
              )}

              {outgoingEdges.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="flex items-center gap-1 text-[var(--sat-text-muted)]">
                    <IconArrowRight size={12} /> To:
                  </span>
                  {outgoingEdges.map((e) => {
                    const toN = nodes.find((n) => n.id === e.toNode);
                    const label = toN ? getNodeLabel(toN) : e.toNode;
                    return (
                      <Button
                        key={e.id}
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedNodeId(e.toNode)}
                        className="h-5 px-1.5 text-[11px] rounded bg-[var(--sat-surface-2)] text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)]"
                      >
                        {label}
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
