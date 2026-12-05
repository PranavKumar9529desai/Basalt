import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { cn } from "@workspace/ui/lib/utils";
import type {
  PreviewAlign,
  PreviewFit,
  PreviewPadding,
  PreviewSize,
  PreviewVariant,
} from "../types/preview";

const DEFAULT_VIRTUAL_WIDTH = 640;
const DEFAULT_PAGE_WIDTH_HINT = 220;

const PADDING_CLASS: Record<PreviewPadding, string> = {
  none: "",
  compact: "p-2",
  comfortable: "p-4",
};

function defaultAlignFor(fit: PreviewFit): PreviewAlign {
  return fit === "contain" || fit === "cover" ? "center" : "top";
}

function defaultPaddingFor(
  fit: PreviewFit,
  variant: PreviewVariant,
): PreviewPadding {
  if (fit === "cover" || fit === "page") return "none";
  return variant === "compact" ? "compact" : "comfortable";
}

function defaultMaxUpscaleFor(variant: PreviewVariant): number {
  return variant === "compact" ? Number.POSITIVE_INFINITY : 1;
}

export interface PreviewFrameProps {
  fit: PreviewFit;
  variant?: PreviewVariant;
  padding?: PreviewPadding;
  align?: PreviewAlign;
  /** Virtual document width in px when `fit="page"`. Defaults to 640. */
  virtualWidth?: number;
  /** Fallback width in px before `ResizeObserver` reports the host box. */
  widthHint?: number;
  /** Maximum upscale multiplier for `fit="contain"` when `intrinsicSize` is known. */
  maxUpscale?: number;
  /** Intrinsic content dimensions used with finite `maxUpscale` in `fit="contain"`. */
  intrinsicSize?: PreviewSize | null;
  className?: string;
  children: ReactNode | ((size: PreviewSize | null) => ReactNode);
}

/**
 * Sizing and alignment container inside a `document preview`. Owns fitting
 * strategies (`contain`, `cover`, `page`, `fill`), SVG sizing isolation, and
 * `ResizeObserver` measurements for geometry-driven renderers.
 */
export function PreviewFrame({
  fit,
  variant = "compact",
  padding,
  align,
  virtualWidth = DEFAULT_VIRTUAL_WIDTH,
  widthHint,
  maxUpscale,
  intrinsicSize,
  className,
  children,
}: PreviewFrameProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const needsMeasurement = fit === "page" || typeof children === "function";
  const [measuredSize, setMeasuredSize] = useState<PreviewSize | null>(null);

  useEffect(() => {
    if (!needsMeasurement) return;
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const update = (width: number, height: number) => {
      const nextWidth = Math.round(width);
      const nextHeight = Math.round(height);
      if (nextWidth <= 0 || nextHeight <= 0) return;
      setMeasuredSize((prev) =>
        prev && prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight },
      );
    };

    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const style = getComputedStyle(el);
      const padX =
        (Number.parseFloat(style.paddingLeft) || 0) +
        (Number.parseFloat(style.paddingRight) || 0);
      const padY =
        (Number.parseFloat(style.paddingTop) || 0) +
        (Number.parseFloat(style.paddingBottom) || 0);
      update(Math.max(0, rect.width - padX), Math.max(0, rect.height - padY));
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      update(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [needsMeasurement]);

  const resolvedAlign = align ?? defaultAlignFor(fit);
  const resolvedPadding = padding ?? defaultPaddingFor(fit, variant);
  const paddingClass = PADDING_CLASS[resolvedPadding];
  const content = typeof children === "function" ? children(measuredSize) : children;

  if (fit === "cover") {
    return (
      <div
        ref={containerRef}
        data-preview-frame="cover"
        data-preview-align={resolvedAlign}
        className={cn(
          "relative h-full w-full overflow-hidden [&>img]:h-full [&>img]:w-full [&>img]:object-cover",
          resolvedAlign === "top"
            ? "[&>img]:object-top"
            : "[&>img]:object-center",
          paddingClass,
          className,
        )}
      >
        {content}
      </div>
    );
  }

  if (fit === "page") {
    const fallbackWidth =
      widthHint && widthHint > 0 ? widthHint : DEFAULT_PAGE_WIDTH_HINT;
    const effectiveWidth = Math.max(
      80,
      (measuredSize?.width ?? fallbackWidth) - 2,
    );
    const scale = effectiveWidth / virtualWidth;
    const virtualHeight = measuredSize?.height
      ? Math.max(240, Math.ceil(measuredSize.height / scale))
      : Math.max(480, Math.ceil((effectiveWidth * 1.2) / scale));

    return (
      <div
        ref={containerRef}
        data-preview-frame="page"
        data-preview-align={resolvedAlign}
        className={cn(
          "relative h-full w-full overflow-hidden",
          paddingClass,
          className,
        )}
      >
        <div
          data-scaled-preview="true"
          className="pointer-events-none select-none overflow-hidden"
          style={{
            width: virtualWidth,
            height: virtualHeight,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
        >
          {content}
        </div>
      </div>
    );
  }

  if (fit === "fill") {
    return (
      <div
        ref={containerRef}
        data-preview-frame="fill"
        data-preview-align={resolvedAlign}
        className={cn(
          "relative flex h-full w-full flex-col overflow-hidden",
          resolvedAlign === "center" ? "justify-center" : "justify-start",
          paddingClass,
          className,
        )}
      >
        {content}
      </div>
    );
  }

  // fit === "contain"
  const resolvedMaxUpscale = maxUpscale ?? defaultMaxUpscaleFor(variant);
  const innerStyle: CSSProperties | undefined =
    intrinsicSize && Number.isFinite(resolvedMaxUpscale) && resolvedMaxUpscale > 0
      ? {
          maxWidth: Math.round(intrinsicSize.width * resolvedMaxUpscale),
          maxHeight: Math.round(intrinsicSize.height * resolvedMaxUpscale),
        }
      : undefined;

  return (
    <div
      ref={containerRef}
      data-preview-frame="contain"
      data-preview-align={resolvedAlign}
      className={cn(
        "relative flex h-full w-full justify-center overflow-hidden",
        resolvedAlign === "top" ? "items-start" : "items-center",
        paddingClass,
        className,
      )}
    >
      <div
        data-preview-frame-inner=""
        className={cn(
          "flex h-full w-full min-h-0 min-w-0 justify-center overflow-hidden [&>svg]:block [&>svg]:h-full [&>svg]:w-full [&>svg]:max-h-full [&>svg]:max-w-full",
          resolvedAlign === "top" ? "items-start" : "items-center",
        )}
        style={innerStyle}
      >
        {content}
      </div>
    </div>
  );
}
