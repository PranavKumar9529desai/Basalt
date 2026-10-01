import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import type { ThemeMeta } from "@workspace/theme/manifest";
import React, { useMemo } from "react";
import { Button } from "../ui/button";
import { ThemePreviewCard, prewarmThemePreviews } from "./ThemePreviewCard";

export interface ThemeCarouselProps {
  /** All available themes to browse. */
  themes: ThemeMeta[];
  /** The currently spotlighted / active theme index. */
  activeIndex: number;
  /** Callback when a card is selected / clicked. */
  onSelectIndex: (index: number) => void;
  /** Optional callback when the spotlight card is confirmed / activated. */
  onConfirm?: (theme: ThemeMeta, origin?: { x: number; y: number }) => void;
  /** Optional extra classes on the carousel stage container. */
  className?: string;
}

// Cards rendered either side of the centre: VISIBLE_HALF is the fan the user
// sees. In the 7-slot pool, 2 additional slots act as offscreen staged slots.
const VISIBLE_HALF = 2;
const EASE = "cubic-bezier(0.4, 0, 0.2, 1)";

/**
 * ThemeCarousel — Omarchy-inspired 3D / 2.5D Coverflow Stage (ADR-002 / T2).
 *
 * ── ARCHITECTURAL REFERENCE & PERFORMANCE INVESTIGATION NOTES ──
 *
 * 1. DESIGN & INTERACTION MODEL:
 *    - Displays a spotlighted active theme flanked by depth-scaled preview cards.
 *    - Navigated via keyboard (ArrowLeft/Right, h/l, quick-jump) or direct click.
 *    - Backed by an offscreen-rendered Canvas texture pipeline (`ThemePreviewCard`).
 *
 * 2. WHAT WAS INVESTIGATED & IMPLEMENTED:
 *    - Iteration 1 (Inline SVG Micro-Workspace):
 *      Rendered ~200 inline SVG/DOM nodes per card, with ~50 `--sat-*` CSS variables
 *      scoped via `data-theme`. On Linux WebKitGTK, mounting/unmounting cards caused
 *      massive DOM subtree construction and style-recalculation lag.
 *    - Iteration 2 (Static SVG Data-URI <img>):
 *      Replaced inline SVG with static `<img src="data:image/svg+xml...">` and
 *      asynchronous `img.decode()` prewarming. However, WebKitGTK's Cairo/Skia 2D
 *      renderer still treated SVG images as resolution-dependent vectors, triggering
 *      CPU rasterization passes whenever CSS `transform: scale()` animated.
 *    - Iteration 3 (Hardware-Accelerated 2D Offscreen Canvas):
 *      Pre-renders theme previews synchronously into offscreen `<canvas>` elements cached
 *      in memory. Target cards blit directly from cache via `ctx.drawImage` in ~0.005ms.
 *      Transforms scale the flat pixel texture without CPU vector rasterization.
 *    - Iteration 4 (Fixed 7-Slot Virtual Ring-Buffer Pool):
 *      Replaced dynamic mounting/unmounting keyed by `theme.id` with 7 permanent DOM slots
 *      (`key={0..6}`). React never creates or destroys DOM nodes during navigation;
 *      cards simply shift offsets with CSS transitions, and the recycled offscreen slot
 *      repositions instantly with `transition: none`.
 *    - Iteration 5 (Compositor Layer Invalidation Cleanup):
 *      Removed `key={activeTheme.id}` and `animate-in zoom-in-95` on the spotlight title,
 *      and eliminated `drop-shadow-md` filters that forced WebKitGTK software repaints.
 *
 * 3. LINUX WEBKITGTK PLATFORM LIMITATIONS (WATCHDOG FINDINGS):
 *    - Profiling via `dev:watchdog` (`/tmp/basalt-reports/watchdog-report.md`) captured
 *      persistent 350ms–480ms main-thread blockages during rapid keyboard stepping.
 *    - Root cause: WebKitGTK on Linux (WebKit2GTK + DMABUF renderer / Wayland/X11 EGL)
 *      locks the main thread when synchronizing hardware compositing for multiple
 *      concurrently animated 3D transformed layers (`perspective`, `translate3d`, `scale`).
 *    - The bottleneck is inside WebKitGTK's native compositor synchronization, not
 *      JavaScript execution (<0.2ms) or React reconciliation.
 *
 * 4. FUTURE DIRECTIONS IF FURTHER ACCELERATION IS REQUIRED:
 *    - If sub-16ms stepping on Linux WebKitGTK is strictly required:
 *      a) Replace 3D coverflow transforms with flat 2D paging (instant discrete swap
 *         or pure 1D horizontal scroll without scale/perspective).
 *      b) Render the entire coverflow stage inside a single unified WebGL `<canvas>`
 *         bypassing DOM/CSS composited layers entirely.
 *      c) Await upstream WebKitGTK improvements to asynchronous layer compositing.
 */
export const ThemeCarousel: React.FC<ThemeCarouselProps> = ({
  themes,
  activeIndex,
  onSelectIndex,
  onConfirm,
  className = "",
}) => {
  const activeTheme = themes[activeIndex] ?? themes[0];

  React.useEffect(() => {
    prewarmThemePreviews(themes);
  }, [themes]);

  // Stable refs for event callbacks
  const onSelectRef = React.useRef(onSelectIndex);
  onSelectRef.current = onSelectIndex;
  const onConfirmRef = React.useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  const handleCardClick = React.useCallback(
    (
      theme: ThemeMeta,
      index: number,
      isSelected: boolean,
      e?: React.MouseEvent<HTMLButtonElement>,
    ) => {
      if (isSelected) {
        const origin = e
          ? { x: Math.round(e.clientX), y: Math.round(e.clientY) }
          : undefined;
        onConfirmRef.current?.(theme, origin);
      } else {
        onSelectRef.current(index);
      }
    },
    [],
  );

  // Fixed 7-slot virtual pool: exactly 7 physical DOM slots are mounted once and
  // never unmounted. On activeIndex change, cards smoothly shift positions via
  // translate3d transforms, and only the recycled offscreen slot repositions instantly.
  const slotCards = useMemo(() => {
    const count = themes.length;
    if (count <= VISIBLE_HALF * 2) {
      return themes.map((theme, index) => {
        const offset = index - activeIndex;
        return {
          slotKey: theme.id,
          theme,
          index,
          offset,
          absOffset: Math.abs(offset),
        };
      });
    }

    return [0, 1, 2, 3, 4, 5, 6].map((slotIndex) => {
      let diff = (((slotIndex - (activeIndex % 7)) % 7) + 7) % 7;
      if (diff > 3) diff -= 7;
      const offset = diff;
      const absOffset = Math.abs(offset);
      const index = (((activeIndex + offset) % count) + count) % count;
      const theme = themes[index]!;
      return {
        slotKey: slotIndex,
        theme,
        index,
        offset,
        absOffset,
      };
    });
  }, [themes, activeIndex]);

  return (
    <div
      className={`relative w-full flex flex-col items-center justify-center select-none overflow-visible py-4 ${className}`}
    >
      {/* ── 2.5D High-Speed GPU Stage ── */}
      <div className="relative w-full h-[400px] sm:h-[470px] md:h-[510px] flex items-center justify-center overflow-visible">
        {/* ── Direct Click Navigation Arrows ── */}
        <Button
          variant="outline"
          size="icon"
          aria-label="Previous theme"
          onClick={(e) => {
            e.stopPropagation();
            onSelectIndex((activeIndex - 1 + themes.length) % themes.length);
          }}
          className="absolute left-2 sm:left-6 z-[60] w-11 h-11 rounded-full bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] shadow-sm"
        >
          <IconChevronLeft size={22} stroke={2} />
        </Button>

        <Button
          variant="outline"
          size="icon"
          aria-label="Next theme"
          onClick={(e) => {
            e.stopPropagation();
            onSelectIndex((activeIndex + 1) % themes.length);
          }}
          className="absolute right-2 sm:right-6 z-[60] w-11 h-11 rounded-full bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] shadow-sm"
        >
          <IconChevronRight size={22} stroke={2} />
        </Button>

        {slotCards.map(({ slotKey, theme, index, offset, absOffset }) => {
          const isSelected = offset === 0;
          const sign = Math.sign(offset);
          const staged = absOffset > VISIBLE_HALF;

          // Pure 2.5D GPU composited transforms: zero 3D matrix rasterization
          const translateX = isSelected
            ? 0
            : sign * (320 + (absOffset - 1) * 140);
          const scale = isSelected ? 1 : Math.max(0.72, 1 - absOffset * 0.12);
          const opacity = isSelected ? 1 : Math.max(0.25, 1 - absOffset * 0.28);
          const zIndex = 50 - absOffset * 10;

          return (
            <div
              key={slotKey}
              style={{
                transform: `translate3d(${translateX}px, 0, 0) scale(${scale})`,
                opacity: staged ? 0 : opacity,
                zIndex,
                transition: staged
                  ? "none"
                  : `transform 100ms ${EASE}, opacity 100ms ${EASE}`,
                willChange: absOffset <= 1 ? "transform" : undefined,
                visibility: staged ? "hidden" : undefined,
                contain: "layout paint style",
              }}
              className={`absolute ${isSelected ? "cursor-default" : "cursor-pointer"}`}
            >
              <ThemePreviewCard
                theme={theme}
                isSelected={isSelected}
                onClick={(e) => handleCardClick(theme, index, isSelected, e)}
              />
            </div>
          );
        })}
      </div>

      {/* ── Active Theme Spotlight: Bold theme name with zero layer invalidation ── */}
      <div className="mt-8 flex flex-col items-center text-center">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--sat-text-primary)] select-none">
          {activeTheme?.label ?? ""}
        </h2>
      </div>
    </div>
  );
};
