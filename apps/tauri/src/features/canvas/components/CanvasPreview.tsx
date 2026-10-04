import { invoke } from "@tauri-apps/api/core";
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
import type { CanvasDocument, CanvasNode } from "../types";

export interface CanvasPreviewProps {
  path: string;
  query?: string;
  matchText?: string;
}

const canvasCache = new Map<string, CanvasDocument>();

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
 * Rich Card & Topology preview for JSON Canvas (.canvas) files rendered inside
 * the search modal preview pane. Focuses on the card containing the match, displays
 * incoming/outgoing connections, and renders a compact topological radar.
 */
export function CanvasPreview({
  path,
  query = "",
  matchText,
}: CanvasPreviewProps) {
  const [doc, setDoc] = useState<CanvasDocument | null>(
    () => canvasCache.get(path) ?? null,
  );
  const [loading, setLoading] = useState<boolean>(() => !canvasCache.has(path));
  const [error, setError] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const cached = canvasCache.get(path);
    if (cached) {
      setDoc(cached);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    const timer = setTimeout(() => {
      invoke<string>("open_canvas", { path })
        .then((jsonStr) => {
          if (cancelled) return;
          try {
            const parsed = JSON.parse(jsonStr) as CanvasDocument;
            canvasCache.set(path, parsed);
            if (canvasCache.size > 50) {
              const firstKey = canvasCache.keys().next().value;
              if (firstKey) canvasCache.delete(firstKey);
            }
            setDoc(parsed);
          } catch {
            setError("Failed to parse canvas document.");
          }
          setLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          console.error("[CanvasPreview] Failed to open canvas:", err);
          setError("Failed to load canvas.");
          setLoading(false);
        });
    }, 50);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [path]);

  // Identify which node matched the search query or matchText
  const matchedNodeId = useMemo(() => {
    if (!doc || !doc.nodes || doc.nodes.length === 0) return null;
    const target = (matchText || "").trim().toLowerCase();
    const q = (query || "").trim().toLowerCase();
    if (!target && !q) return doc.nodes[0]?.id ?? null;

    const matches = (s?: string) => {
      if (!s) return false;
      const lower = s.toLowerCase();
      return (
        (target ? lower.includes(target) : false) ||
        (q ? lower.includes(q) : false)
      );
    };

    for (const node of doc.nodes) {
      if (node.type === "text" && matches(node.text)) {
        return node.id;
      }
      if (
        node.type === "file" &&
        (matches(node.file) || matches(node.subpath))
      ) {
        return node.id;
      }
      if (node.type === "link" && matches(node.url)) {
        return node.id;
      }
      if (node.type === "group" && matches(node.label)) {
        return node.id;
      }
    }
    return doc.nodes[0]?.id ?? null;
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

  // Compute mini radar bounds
  const minX = Math.min(...nodes.map((n) => n.x));
  const minY = Math.min(...nodes.map((n) => n.y));
  const maxX = Math.max(...nodes.map((n) => n.x + n.width));
  const maxY = Math.max(...nodes.map((n) => n.y + n.height));
  const radarW = Math.max(100, maxX - minX);
  const radarH = Math.max(70, maxY - minY);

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
                <span className="font-medium truncate">{currentNode.file}</span>
                {currentNode.subpath && (
                  <span className="text-[11px] text-[var(--sat-text-muted)]">
                    #{currentNode.subpath}
                  </span>
                )}
              </div>
            )}

            {currentNode.type === "link" && (
              <div className="flex items-center gap-2 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-3 text-xs text-[var(--sat-accent-primary)]">
                <IconLink size={16} />
                <span className="truncate underline">{currentNode.url}</span>
              </div>
            )}

            {currentNode.type === "group" && (
              <div className="text-xs text-[var(--sat-text-secondary)] italic">
                Group container: {currentNode.label || "Unnamed group"}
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

          {/* Mini radar / topological overview */}
          <div className="rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-2.5 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[10px] text-[var(--sat-text-muted)]">
              <span>Topology Radar</span>
              <span className="italic">Click a card above to inspect</span>
            </div>
            <div className="h-20 w-full overflow-hidden rounded bg-[var(--sat-surface-2)]/60 relative flex items-center justify-center">
              <svg
                viewBox={`${minX - 20} ${minY - 20} ${radarW + 40} ${radarH + 40}`}
                className="h-full w-full"
                preserveAspectRatio="xMidYMid meet"
              >
                {/* Edges */}
                {edges.map((e) => {
                  const f = nodes.find((n) => n.id === e.fromNode);
                  const t = nodes.find((n) => n.id === e.toNode);
                  if (!f || !t) return null;
                  return (
                    <line
                      key={e.id}
                      x1={f.x + f.width / 2}
                      y1={f.y + f.height / 2}
                      x2={t.x + t.width / 2}
                      y2={t.y + t.height / 2}
                      stroke="var(--sat-layout-border)"
                      strokeWidth={1.5}
                      strokeDasharray="2 2"
                    />
                  );
                })}
                {/* Nodes */}
                {nodes.map((n) => {
                  const isCurrent = n.id === currentNode.id;
                  return (
                    <rect
                      key={n.id}
                      x={n.x}
                      y={n.y}
                      width={n.width}
                      height={n.height}
                      rx={6}
                      fill={
                        isCurrent
                          ? "var(--sat-accent-primary)"
                          : "var(--sat-surface-3, #333)"
                      }
                      opacity={isCurrent ? 0.9 : 0.4}
                      stroke={
                        isCurrent
                          ? "var(--sat-accent-primary)"
                          : "var(--sat-layout-border)"
                      }
                      strokeWidth={isCurrent ? 2 : 1}
                    />
                  );
                })}
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
