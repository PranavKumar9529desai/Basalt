import { useEffect, useId, useMemo, useRef, type ReactNode } from "react";
import { cn } from "@workspace/ui/lib/utils";

const DEFAULT_WIDTH = 200;
const DEFAULT_HEIGHT = 240;

export interface FolderPaths {
  width: number;
  height: number;
  pocketHeight: number;
  backPlate: string;
  pocketOutline: string;
  pocketTopRim: string;
  pocketClip: string;
}

function fmt(value: number): string {
  return Number(value.toFixed(4)).toString();
}

/**
 * Generates pixel-accurate SVG paths for a folder card's backplate, front pocket,
 * and normalized `objectBoundingBox` clip path so corner radii stay circular at any width.
 */
export function buildFolderPaths(
  rawWidth = DEFAULT_WIDTH,
  rawHeight = DEFAULT_HEIGHT,
): FolderPaths {
  const width = Math.max(120, Math.round(rawWidth));
  const height = Math.max(144, Math.round(rawHeight));
  const inset = 1;
  const radius = Math.min(15, Math.max(8, Math.round(width * 0.075)));
  const tabRadius = Math.min(12, Math.max(6, radius - 3));
  const tabTop = inset + 3;
  const tabDrop = Math.min(20, Math.max(14, Math.round(height * 0.075)));
  const shoulderTop = tabTop + tabDrop;
  const tabEnd = Math.round(width * 0.36);
  const shoulderEnd = Math.round(width * 0.49);
  const shoulderMid1 = tabEnd + Math.round((shoulderEnd - tabEnd) * 0.46);
  const shoulderMid2 = tabEnd + Math.round((shoulderEnd - tabEnd) * 0.54);

  const right = width - inset;
  const bottom = height - inset;

  const backPlate = [
    `M ${inset} ${inset + radius}`,
    `Q ${inset} ${tabTop} ${inset + tabRadius} ${tabTop}`,
    `L ${tabEnd} ${tabTop}`,
    `C ${shoulderMid1} ${tabTop} ${shoulderMid2} ${shoulderTop} ${shoulderEnd} ${shoulderTop}`,
    `L ${right - radius} ${shoulderTop}`,
    `Q ${right} ${shoulderTop} ${right} ${shoulderTop + radius}`,
    `L ${right} ${bottom - radius}`,
    `Q ${right} ${bottom} ${right - radius} ${bottom}`,
    `L ${inset + radius} ${bottom}`,
    `Q ${inset} ${bottom} ${inset} ${bottom - radius}`,
    "Z",
  ].join(" ");

  const pocketHeight = Math.max(64, Math.round(height * 0.45));
  const pocketNotch = Math.min(10, Math.max(6, Math.round(pocketHeight * 0.075)));
  const pocketRadius = Math.min(15, Math.max(8, Math.round(pocketHeight * 0.14)));
  const pocketTabEnd = Math.round(width * 0.32);
  const pocketShoulderEnd = Math.round(width * 0.47);
  const pocketMid1 = pocketTabEnd + Math.round((pocketShoulderEnd - pocketTabEnd) * 0.4);
  const pocketMid2 = pocketTabEnd + Math.round((pocketShoulderEnd - pocketTabEnd) * 0.6);
  const pocketShoulderTop = inset + pocketNotch;
  const pocketBottom = pocketHeight - inset;

  const pocketTopRim = [
    `M ${inset} ${inset + pocketRadius}`,
    `Q ${inset} ${inset} ${inset + pocketRadius} ${inset}`,
    `L ${pocketTabEnd} ${inset}`,
    `C ${pocketMid1} ${inset} ${pocketMid2} ${pocketShoulderTop} ${pocketShoulderEnd} ${pocketShoulderTop}`,
    `L ${right - pocketRadius} ${pocketShoulderTop}`,
    `Q ${right} ${pocketShoulderTop} ${right} ${pocketShoulderTop + pocketRadius}`,
  ].join(" ");

  const pocketOutline = [
    pocketTopRim,
    `L ${right} ${pocketBottom - pocketRadius}`,
    `Q ${right} ${pocketBottom} ${right - pocketRadius} ${pocketBottom}`,
    `L ${inset + pocketRadius} ${pocketBottom}`,
    `Q ${inset} ${pocketBottom} ${inset} ${pocketBottom - pocketRadius}`,
    "Z",
  ].join(" ");

  const nx = (x: number) => fmt(x / width);
  const ny = (y: number) => fmt(y / pocketHeight);

  const pocketClip = [
    `M ${nx(inset)} ${ny(inset + pocketRadius)}`,
    `Q ${nx(inset)} ${ny(inset)} ${nx(inset + pocketRadius)} ${ny(inset)}`,
    `L ${nx(pocketTabEnd)} ${ny(inset)}`,
    `C ${nx(pocketMid1)} ${ny(inset)} ${nx(pocketMid2)} ${ny(pocketShoulderTop)} ${nx(pocketShoulderEnd)} ${ny(pocketShoulderTop)}`,
    `L ${nx(right - pocketRadius)} ${ny(pocketShoulderTop)}`,
    `Q ${nx(right)} ${ny(pocketShoulderTop)} ${nx(right)} ${ny(pocketShoulderTop + pocketRadius)}`,
    `L ${nx(right)} ${ny(pocketBottom - pocketRadius)}`,
    `Q ${nx(right)} ${ny(pocketBottom)} ${nx(right - pocketRadius)} ${ny(pocketBottom)}`,
    `L ${nx(inset + pocketRadius)} ${ny(pocketBottom)}`,
    `Q ${nx(inset)} ${ny(pocketBottom)} ${nx(inset)} ${ny(pocketBottom - pocketRadius)}`,
    "Z",
  ].join(" ");

  return {
    width,
    height,
    pocketHeight,
    backPlate,
    pocketOutline,
    pocketTopRim,
    pocketClip,
  };
}

const POCKET_GLASS_DEFAULT =
  "linear-gradient(180deg, color-mix(in oklch, var(--sat-surface-3) 78%, transparent) 0%, color-mix(in oklch, var(--sat-surface-2) 97%, transparent) 42%, color-mix(in oklch, var(--sat-surface-2) 98%, transparent) 100%)";

const POCKET_GLASS_DROP =
  "linear-gradient(180deg, color-mix(in oklch, var(--sat-accent-primary) 16%, color-mix(in oklch, var(--sat-surface-3) 80%, transparent)) 0%, color-mix(in oklch, var(--sat-accent-primary) 12%, color-mix(in oklch, var(--sat-surface-2) 97%, transparent)) 42%, color-mix(in oklch, var(--sat-accent-primary) 10%, color-mix(in oklch, var(--sat-surface-2) 98%, transparent)) 100%)";

export interface FolderShapeProps {
  children?: ReactNode;
  pocketContent?: ReactNode;
  width?: number;
  height?: number;
  isDropTarget?: boolean;
  isPressed?: boolean;
  isArriving?: boolean;
  className?: string;
}

/**
 * Physical SVG folder silhouette with a top-left tab, curved shoulder cutout,
 * middle stack layer for paper previews, and clipped frosted-glass front pocket.
 */
export function FolderShape({
  children,
  pocketContent,
  width = DEFAULT_WIDTH,
  height = DEFAULT_HEIGHT,
  isDropTarget = false,
  isPressed = false,
  isArriving = false,
  className,
}: FolderShapeProps) {
  const rawId = useId();
  const pocketClipId = `folder-pocket-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const shapeRef = useRef<HTMLDivElement>(null);

  const paths = useMemo(() => buildFolderPaths(width, height), [width, height]);

  useEffect(() => {
    if (!isArriving) return;
    const el = shapeRef.current;
    if (!el || typeof el.animate !== "function") return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
    ) {
      return;
    }
    const animation = el.animate(
      [
        { transform: "translateY(0px) scale(1)" },
        { transform: "translateY(3px) scale(0.985)" },
        { transform: "translateY(0px) scale(1)" },
      ],
      { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
    return () => animation.cancel();
  }, [isArriving]);

  const outlinePathProps = {
    stroke: isDropTarget
      ? "var(--sat-accent-primary)"
      : "var(--sat-layout-border)",
    strokeWidth: isDropTarget ? 1.5 : 1,
    vectorEffect: "non-scaling-stroke" as const,
    className: "transition-colors duration-200 motion-reduce:transition-none",
  };

  return (
    <div
      ref={shapeRef}
      data-folder-shape="true"
      data-drop-target={isDropTarget ? "true" : undefined}
      data-pressed={isPressed ? "true" : undefined}
      data-arriving={isArriving ? "true" : undefined}
      className={cn(
        "relative h-full w-full select-none transition-transform duration-150 ease-out motion-reduce:transform-none motion-reduce:transition-none",
        isPressed && "motion-safe:translate-y-0.5 motion-safe:scale-[0.992]",
        className,
      )}
    >
      <svg
        data-folder-back="true"
        viewBox={`0 0 ${paths.width} ${paths.height}`}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 size-full overflow-visible"
      >
        <path
          d={paths.backPlate}
          fill="var(--sat-surface-2)"
          {...outlinePathProps}
        />
      </svg>

      <div data-folder-stack="true" className="relative z-20 h-full w-full">
        {children}
      </div>

      <div
        data-folder-pocket="true"
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 top-[55%] z-30 transition-transform duration-200 ease-out motion-reduce:transform-none motion-reduce:transition-none",
          isDropTarget
            ? "motion-safe:[transform:translateY(5px)_rotate(-1.6deg)]"
            : isPressed
              ? "motion-safe:[transform:translateY(3px)]"
              : "motion-safe:group-hover:[transform:translateY(2px)_rotate(-1deg)]",
        )}
      >
        <svg
          width="0"
          height="0"
          aria-hidden="true"
          className="pointer-events-none absolute size-0"
        >
          <defs>
            <clipPath id={pocketClipId} clipPathUnits="objectBoundingBox">
              <path d={paths.pocketClip} />
            </clipPath>
          </defs>
        </svg>

        <div
          data-folder-pocket-glass="true"
          className="pointer-events-none absolute inset-0 transition-[background] duration-200 motion-reduce:transition-none"
          style={{
            clipPath: `url(#${pocketClipId})`,
            backdropFilter: "blur(16px)",
            background: isDropTarget ? POCKET_GLASS_DROP : POCKET_GLASS_DEFAULT,
          }}
        />

        <svg
          data-folder-pocket-rim="true"
          viewBox={`0 0 ${paths.width} ${paths.pocketHeight}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
        >
          <path
            d={paths.pocketOutline}
            fill="none"
            {...outlinePathProps}
          />
          <path
            data-folder-specular-rim="true"
            d={paths.pocketTopRim}
            fill="none"
            stroke={
              isDropTarget
                ? "var(--sat-accent-primary)"
                : "color-mix(in oklch, var(--sat-text-primary) 18%, transparent)"
            }
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            style={
              isDropTarget
                ? undefined
                : {
                    filter:
                      "drop-shadow(0 -1px 3px color-mix(in oklch, var(--sat-text-primary) 12%, transparent))",
                  }
            }
            className={cn(
              "transition-colors duration-200 motion-reduce:transition-none",
              !isDropTarget &&
                "[[data-theme-mode=light]_&]:stroke-[color-mix(in_oklch,var(--sat-surface-1)_85%,transparent)]",
            )}
          />
        </svg>

        {pocketContent && (
          <div className="relative z-10 h-full w-full">{pocketContent}</div>
        )}
      </div>
    </div>
  );
}
