import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  ExternalLinkIcon,
  RotateCcwIcon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "../icons";
import { useEventListener } from "@workspace/utils";
import { Button } from "../ui/button";
import type { ImageLightboxProps } from "./types";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 10;

export function ImageLightbox({
  open,
  items,
  activeIndex,
  onIndexChange,
  onClose,
  onOpenSystem,
  onCopyImage,
}: ImageLightboxProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [hasError, setHasError] = useState(false);
  const dragStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const containerRef = useRef<HTMLDialogElement>(null);

  const currentItem = items[activeIndex];

  // Reset zoom & pan when image changes
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setHasError(false);
  }, [activeIndex]);

  const handlePrev = useCallback(() => {
    if (items.length <= 1) return;
    onIndexChange((activeIndex - 1 + items.length) % items.length);
  }, [items.length, activeIndex, onIndexChange]);

  const handleNext = useCallback(() => {
    if (items.length <= 1) return;
    onIndexChange((activeIndex + 1) % items.length);
  }, [items.length, activeIndex, onIndexChange]);

  const handleZoomIn = useCallback(() => {
    setZoom((z) => Math.min(MAX_ZOOM, Math.round(z * 1.25 * 10) / 10));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((z) => {
      const next = Math.max(MIN_ZOOM, Math.round((z / 1.25) * 10) / 10);
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const handleZoomReset = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  // Keyboard navigation
  useEventListener<KeyboardEvent>(
    window,
    "keydown",
    (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === "-") {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === "0") {
        e.preventDefault();
        handleZoomReset();
      }
    },
    { enabled: open },
  );

  // Focus trap / focus restoration
  useEffect(() => {
    if (open) {
      containerRef.current?.focus();
    }
  }, [open]);

  if (!open || !currentItem) return null;

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setZoom((z) => {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z * factor));
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (zoom <= 1) return;
    e.preventDefault();
    setIsDragging(true);
    dragStart.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStart.current.x;
    const dy = e.clientY - dragStart.current.y;
    setPan({
      x: dragStart.current.panX + dx,
      y: dragStart.current.panY + dy,
    });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!isDragging) return;
    setIsDragging(false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (zoom > 1) {
      handleZoomReset();
    } else {
      setZoom(2.5);
    }
  };

  // `basalt-no-drag-region`: the window's top band is the drag surface for the
  // frameless title bar, and the OS turns a click inside a drag region into a
  // window move instead of delivering it to the DOM. The lightbox paints over
  // that band, so its own area opts out — otherwise the top-row controls
  // (zoom, open, close) are dead to the mouse.
  return (
    <dialog
      ref={containerRef}
      open
      aria-label="Image Preview"
      className="basalt-no-drag-region fixed inset-0 m-0 z-50 flex h-full w-full max-h-none max-w-none flex-col items-center justify-between select-none border-0 p-0 bg-black/92 backdrop-blur-md outline-none animate-in fade-in duration-150"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close preview"
        className="absolute inset-0 z-0 h-full w-full cursor-default border-0 bg-transparent p-0"
        onClick={onClose}
      />
      {/* Top Header Bar */}
      <div className="z-10 flex h-12 w-full items-center justify-between px-4 bg-gradient-to-b from-black/60 to-transparent">
        <div className="flex items-center gap-2 overflow-hidden sat-type-compact text-[var(--sat-text-muted)]">
          {items.length > 1 && (
            <span className="font-mono sat-type-label px-1.5 py-0.5 rounded bg-white/10 text-white/80 shrink-0">
              {activeIndex + 1} / {items.length}
            </span>
          )}
          <span className="truncate text-white/90 font-medium">
            {currentItem.title || currentItem.target}
          </span>
          {currentItem.alt && currentItem.alt !== currentItem.target && (
            <span className="truncate text-white/50 sat-type-label">
              ({currentItem.alt})
            </span>
          )}
        </div>

        {/* Toolbar Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={handleZoomOut}
            title="Zoom out (-)"
            className="h-8 w-8 text-white/70 hover:text-white hover:bg-white/10"
          >
            <ZoomOutIcon size={16} />
          </Button>
          <span className="w-12 text-center font-mono sat-type-label text-white/70">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleZoomIn}
            title="Zoom in (+)"
            className="h-8 w-8 text-white/70 hover:text-white hover:bg-white/10"
          >
            <ZoomInIcon size={16} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleZoomReset}
            title="Reset zoom (0)"
            className="h-8 w-8 text-white/70 hover:text-white hover:bg-white/10"
          >
            <RotateCcwIcon size={16} />
          </Button>

          {onCopyImage && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onCopyImage(currentItem)}
              title="Copy image"
              className="h-8 w-8 text-white/70 hover:text-white hover:bg-white/10"
            >
              <CopyIcon size={16} />
            </Button>
          )}

          {onOpenSystem && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onOpenSystem(currentItem.target)}
              title="Open in default app"
              className="h-8 w-8 text-white/70 hover:text-white hover:bg-white/10"
            >
              <ExternalLinkIcon size={16} />
            </Button>
          )}

          <div className="h-4 w-px bg-white/20 mx-1" />

          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            title="Close (Escape)"
            className="h-8 w-8 text-white/70 hover:text-white hover:bg-white/10"
          >
            <XIcon size={18} />
          </Button>
        </div>
      </div>

      {/* Main Canvas */}
      <div
        className="relative flex h-full w-full flex-1 items-center justify-center overflow-hidden"
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        style={{
          cursor:
            zoom > 1
              ? isDragging
                ? "grabbing"
                : "grab"
              : "zoom-in",
        }}
      >
        {hasError ? (
          <div className="flex flex-col items-center gap-2 p-6 text-center text-white/60">
            <span className="sat-type-body">Could not load {currentItem.target}</span>
          </div>
        ) : (
          <img
            src={currentItem.url}
            alt={currentItem.alt || currentItem.target}
            draggable={false}
            onError={() => setHasError(true)}
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transition: isDragging ? "none" : "transform 150ms ease-out",
              maxHeight: "85vh",
              maxWidth: "85vw",
              objectFit: "contain",
              pointerEvents: "none",
            }}
          />
        )}
      </div>

      {/* Left / Right Carousel Controls */}
      {items.length > 1 && (
        <>
          <Button
            variant="ghost"
            size="icon"
            onClick={handlePrev}
            title="Previous image (Left Arrow)"
            className="absolute left-4 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-black/40 text-white/70 hover:bg-black/70 hover:text-white"
          >
            <ChevronLeftIcon size={24} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleNext}
            title="Next image (Right Arrow)"
            className="absolute right-4 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-black/40 text-white/70 hover:bg-black/70 hover:text-white"
          >
            <ChevronRightIcon size={24} />
          </Button>
        </>
      )}

      {/* Bottom Hint */}
      <div className="z-10 flex h-8 w-full items-center justify-center sat-type-label text-white/40 pb-2">
        <span>Scroll to zoom · Double-click to toggle · Esc to close</span>
      </div>
    </dialog>
  );
}
