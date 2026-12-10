import { Icon } from "@workspace/ui/components/icons";
import { memo, useMemo, useState, useRef, useEffect, useCallback } from "react";
import { NodeResizer, type NodeProps } from "@xyflow/react";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@workspace/ui/components/ui/tooltip";
import type { CanvasXYNode } from "../lib/mapper";
import { resolveCanvasColor } from "../lib/colors";
import { CardHandles } from "./CardHandles";
import { useCanvas } from "../lib/CanvasContext";
import { useCanvasNodeVisibility } from "../hooks/useCanvasNodeVisibility";

function normalizeUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function LinkNodeInner({ id, data, selected }: NodeProps<CanvasXYNode>) {
  const canvas = useCanvas();
  const url = (data.url as string) || "";
  const color = data.color as string | undefined;
  const borderColor = resolveCanvasColor(color, "var(--sat-layout-border)");

  // If newly created with empty or default placeholder, start in edit mode
  const [isEditing, setIsEditing] = useState(url === "" || url === "https://");
  const [inputUrl, setInputUrl] = useState(url);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelledRef = useRef(false);
  const { nodeRef, isVisible } = useCanvasNodeVisibility(selected || isEditing);

  useEffect(() => {
    setInputUrl(url);
  }, [url]);

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const domain = useMemo(() => {
    try {
      const parsed = new URL(url);
      return parsed.hostname || url;
    } catch {
      return url.replace(/^https?:\/\//, "").split("/")[0] || url;
    }
  }, [url]);

  const hasValidUrl =
    url.trim() !== "" && url.trim() !== "https://" && url.trim() !== "http://";

  const commitUrl = useCallback(
    (nextValue: string) => {
      if (cancelledRef.current) return;
      cancelledRef.current = true;
      setIsEditing(false);
      const normalized = normalizeUrl(nextValue);
      if (normalized !== url) {
        canvas.updateNodeData(id, { url: normalized });
      }
    },
    [id, url, canvas],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancelledRef.current = true;
        setIsEditing(false);
        setInputUrl(url);
      }
    },
    [url],
  );

  const handleOpen = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!url || url === "https://") {
      cancelledRef.current = false;
      setIsEditing(true);
      return;
    }
    window.open(url, "_blank");
  };

  const startEditing = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    cancelledRef.current = false;
    setIsEditing(true);
  };

  return (
    <div ref={nodeRef} className="group relative w-full h-full">
      <NodeResizer
        minWidth={180}
        minHeight={80}
        isVisible={selected}
        onResizeEnd={() => canvas.saveNow()}
      />
      <CardHandles borderColor={borderColor} selected={selected} />

      <div
        className="w-full h-full rounded-md border-2 bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] shadow-sm overflow-hidden flex flex-col transition-colors"
        style={{ borderColor, contain: "layout style paint" }}
      >
        {/* Header bar */}
        <div
          className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/60 select-none cursor-grab active:cursor-grabbing"
          onDoubleClick={startEditing}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Icon
              name="world"
              size={15}
              className="text-[var(--sat-accent-blue)] shrink-0"
            />
            <span className="sat-type-compact font-semibold truncate text-[var(--sat-text-primary)]">
              {domain || "Web Link"}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isEditing ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="sat-ghost"
                      size="icon-xs"
                      onClick={() =>
                        commitUrl(inputRef.current?.value ?? inputUrl)
                      }
                      className="text-[var(--sat-accent-primary)] hover:text-[var(--sat-accent-primary)] hover:bg-[var(--sat-surface-3)]"
                      aria-label="Done"
                    >
                      <Icon name="check" size={13} />
                    </Button>
                  }
                />
                <TooltipContent>Done</TooltipContent>
              </Tooltip>
            ) : (
              <>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant="sat-ghost"
                        size="icon-xs"
                        onClick={startEditing}
                        className="hover:bg-[var(--sat-surface-3)]"
                        aria-label="Edit URL"
                      >
                        <Icon name="pencil" size={13} />
                      </Button>
                    }
                  />
                  <TooltipContent>Edit URL</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant="sat-ghost"
                        size="icon-xs"
                        onClick={handleOpen}
                        className="hover:bg-[var(--sat-surface-3)]"
                        aria-label="Open in browser"
                      >
                        <Icon name="external-link" size={13} />
                      </Button>
                    }
                  />
                  <TooltipContent>Open in browser</TooltipContent>
                </Tooltip>
              </>
            )}
          </div>
        </div>

        {/* URL Body / Live Web Preview */}
        <div className="flex-1 w-full h-full overflow-hidden flex flex-col relative">
          {isVisible ? (
            isEditing ? (
              <form
                className="p-3 flex flex-col justify-center gap-1 w-full h-full"
                onSubmit={(e) => {
                  e.preventDefault();
                  commitUrl(inputRef.current?.value ?? inputUrl);
                }}
              >
                <Input
                  ref={inputRef}
                  type="text"
                  value={inputUrl}
                  onChange={(e) => setInputUrl(e.target.value)}
                  onKeyDown={handleKeyDown}
                  onBlur={(e) => commitUrl(e.currentTarget.value)}
                  onDoubleClick={(e) => e.stopPropagation()}
                  aria-label="Web page address"
                  placeholder="https://example.com"
                  className="w-full sat-type-compact font-mono px-2 py-1.5 rounded border border-[var(--sat-accent-fill)] bg-[var(--sat-surface-0)] text-[var(--sat-text-primary)] outline-hidden"
                />
                <span className="sat-type-micro text-[var(--sat-text-muted)]">
                  Press Enter to save, Escape to cancel
                </span>
                <Button
                  type="submit"
                  tabIndex={-1}
                  className="sr-only"
                  aria-label={`Save web page address "${url}"`}
                >
                  Confirm
                </Button>
              </form>
            ) : hasValidUrl ? (
              <div className="relative w-full h-full flex-1 overflow-hidden bg-[var(--sat-surface-0)]">
                <iframe
                  src={url}
                  title={domain || "Embedded Webpage"}
                  className={`w-full h-full border-0 ${selected ? "pointer-events-auto" : "pointer-events-none"}`}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-presentation"
                  loading="lazy"
                />
                {!selected && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <div
                          className="absolute inset-0 z-10 bg-transparent cursor-pointer"
                          onDoubleClick={startEditing}
                        />
                      }
                    />
                    <TooltipContent>
                      Click to select card · Double-click to edit URL
                    </TooltipContent>
                  </Tooltip>
                )}
              </div>
            ) : (
              <div
                className="flex-1 p-3 flex flex-col justify-center items-center cursor-pointer text-center"
                onDoubleClick={startEditing}
              >
                <span className="sat-type-compact text-[var(--sat-text-muted)]">
                  Double-click to set website URL
                </span>
              </div>
            )
          ) : (
            <div
              className="canvas-node-placeholder w-full h-full bg-[var(--sat-surface-2)]"
              aria-label="Canvas link content not loaded"
            />
          )}
        </div>
      </div>
    </div>
  );
}

export const LinkNode = memo(LinkNodeInner);
