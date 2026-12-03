import { useId, type ReactNode } from "react";
import { cn } from "@workspace/ui/lib/utils";

const BACK_PLATE_PATH =
  "M 1 16 Q 1 4 13 4 L 72 4 C 84 4 86 22 98 22 L 185 22 Q 199 22 199 36 L 199 224 Q 199 239 184 239 L 16 239 Q 1 239 1 224 Z";

const POCKET_OUTLINE_PATH =
  "M 1 15 Q 1 1 15 1 L 64 1 C 76 1 82 9 94 9 L 185 9 Q 199 9 199 23 L 199 92 Q 199 107 184 107 L 16 107 Q 1 107 1 92 Z";

const POCKET_TOP_RIM_PATH =
  "M 1 15 Q 1 1 15 1 L 64 1 C 76 1 82 9 94 9 L 185 9 Q 199 9 199 23";

// Normalized objectBoundingBox projection of POCKET_OUTLINE_PATH (200 x 108).
const POCKET_CLIP_PATH =
  "M 0.005 0.1389 Q 0.005 0.0093 0.075 0.0093 L 0.32 0.0093 C 0.38 0.0093 0.41 0.0833 0.47 0.0833 L 0.925 0.0833 Q 0.995 0.0833 0.995 0.213 L 0.995 0.8519 Q 0.995 0.9907 0.92 0.9907 L 0.08 0.9907 Q 0.005 0.9907 0.005 0.8519 Z";

const POCKET_GLASS_DEFAULT =
  "linear-gradient(180deg, color-mix(in srgb, var(--sat-surface-3) 76%, transparent) 0%, color-mix(in srgb, var(--sat-surface-2) 86%, transparent) 100%)";

const POCKET_GLASS_DROP =
  "linear-gradient(180deg, color-mix(in srgb, var(--sat-accent-primary) 16%, color-mix(in srgb, var(--sat-surface-3) 78%, transparent)) 0%, color-mix(in srgb, var(--sat-accent-primary) 10%, color-mix(in srgb, var(--sat-surface-2) 88%, transparent)) 100%)";

export interface FolderShapeProps {
  children?: ReactNode;
  pocketContent?: ReactNode;
  isDropTarget?: boolean;
  className?: string;
}

/**
 * Physical SVG folder silhouette with a top-left tab, curved shoulder cutout,
 * middle stack layer for paper previews, and clipped frosted-glass front pocket.
 */
export function FolderShape({
  children,
  pocketContent,
  isDropTarget = false,
  className,
}: FolderShapeProps) {
  const rawId = useId();
  const pocketClipId = `folder-pocket-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <div
      data-folder-shape="true"
      data-drop-target={isDropTarget ? "true" : undefined}
      className={cn("relative h-full w-full select-none", className)}
    >
      <svg
        data-folder-back="true"
        viewBox="0 0 200 240"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 size-full overflow-visible"
        style={{ filter: "drop-shadow(var(--sat-shadow-md))" }}
      >
        <path
          d={BACK_PLATE_PATH}
          fill="var(--sat-surface-2)"
          stroke={
            isDropTarget
              ? "var(--sat-accent-primary)"
              : "var(--sat-layout-border)"
          }
          strokeWidth={isDropTarget ? 1.5 : 1}
          vectorEffect="non-scaling-stroke"
          className={cn(
            "transition-colors duration-200 motion-reduce:transition-none",
            !isDropTarget &&
              "group-hover:stroke-[color-mix(in_srgb,var(--sat-layout-border)_60%,var(--sat-text-muted))] group-focus-within:stroke-[var(--sat-accent-primary)]",
          )}
        />
      </svg>

      <div data-folder-stack="true" className="relative z-20 h-full w-full">
        {children}
      </div>

      <div
        data-folder-pocket="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 top-[55%] z-30"
      >
        <svg
          width="0"
          height="0"
          aria-hidden="true"
          className="pointer-events-none absolute size-0"
        >
          <defs>
            <clipPath id={pocketClipId} clipPathUnits="objectBoundingBox">
              <path d={POCKET_CLIP_PATH} />
            </clipPath>
          </defs>
        </svg>

        <div
          data-folder-pocket-glass="true"
          className="pointer-events-none absolute inset-0 transition-[background] duration-200 motion-reduce:transition-none"
          style={{
            clipPath: `url(#${pocketClipId})`,
            backdropFilter: "blur(16px)",
            WebkitBackdropFilter: "blur(16px)",
            background: isDropTarget ? POCKET_GLASS_DROP : POCKET_GLASS_DEFAULT,
          }}
        />

        <svg
          data-folder-pocket-rim="true"
          viewBox="0 0 200 108"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
        >
          <path
            d={POCKET_OUTLINE_PATH}
            fill="none"
            stroke={
              isDropTarget
                ? "var(--sat-accent-primary)"
                : "var(--sat-layout-border)"
            }
            strokeWidth={isDropTarget ? 1.5 : 1}
            vectorEffect="non-scaling-stroke"
            className={cn(
              "transition-colors duration-200 motion-reduce:transition-none",
              !isDropTarget &&
                "group-hover:stroke-[color-mix(in_srgb,var(--sat-layout-border)_55%,var(--sat-text-muted))] group-focus-within:stroke-[var(--sat-accent-primary)]",
            )}
          />
          <path
            data-folder-specular-rim="true"
            d={POCKET_TOP_RIM_PATH}
            fill="none"
            stroke={
              isDropTarget
                ? "var(--sat-accent-primary)"
                : "color-mix(in srgb, var(--sat-surface-3) 70%, var(--sat-layout-border))"
            }
            strokeWidth={1.25}
            vectorEffect="non-scaling-stroke"
            className="transition-colors duration-200 motion-reduce:transition-none"
          />
        </svg>

        {pocketContent && (
          <div className="relative z-10 h-full w-full">{pocketContent}</div>
        )}
      </div>
    </div>
  );
}
