import { Icon, resolveIcon } from "@workspace/ui/components/icons";
import type { ThemeMeta } from "@workspace/theme/manifest";
import React, { memo } from "react";
import { Ribbon, type RibbonItemData } from "../ribbon";
import { WorkspaceFrame } from "../workspace-frame";
import { MINI_CARD_WIDTH, MINI_GEOMETRY } from "./mini-geometry";
import { MiniDock, MiniPanes, MiniStatusBar } from "./MiniWorkspace";

export interface ThemePreviewCardProps {
  /** Metadata of the theme to preview. */
  theme: ThemeMeta;
  /** Whether this card is currently selected / spotlighted in the carousel. */
  isSelected?: boolean;
  /** Optional click handler. */
  onClick?: (e: React.MouseEvent<HTMLElement>) => void;
  /** Optional extra classes on the card container. */
  className?: string;
  /** Rendered width; the miniature scales with it (default 720). */
  width?: number;
}

/** Chromium-only `zoom` keeps text crisp; `transform: scale()` would blur it. */
const BASE_ZOOM = MINI_CARD_WIDTH / MINI_GEOMETRY.width;

/** The ribbon the app renders, as a fixture — same items, same order. */
const RIBBON_TOP: RibbonItemData[] = [
  {
    id: "toggle",
    icon: <Icon name="layout-sidebar-left-collapse" size={16} stroke={2} />,
    label: "Toggle sidebar",
  },
  {
    id: "starred",
    icon: <Icon name="star" size={16} stroke={2} />,
    label: "Bookmarks",
  },
  {
    id: "search",
    icon: <Icon name="search" size={16} stroke={2} />,
    label: "Search",
  },
  {
    id: "graph",
    icon: <Icon name="sitemap" size={16} stroke={2} />,
    label: "Graph",
  },
  {
    id: "canvas",
    icon: <Icon name="layout-board-split" size={16} stroke={2} />,
    label: "Canvas",
  },
  {
    id: "calendar",
    icon: <Icon name="calendar-event" size={16} stroke={2} />,
    label: "Calendar",
  },
  {
    id: "draw",
    icon: <Icon name="pencil" size={16} stroke={2} />,
    label: "Drawing",
  },
];
const RIBBON_BOTTOM: RibbonItemData[] = [
  {
    id: "settings",
    icon: <Icon name="settings" size={16} stroke={2} />,
    label: "Settings",
  },
];

const MiniCaptions: React.FC = () => (
  <div
    style={{
      display: "flex",
      height: MINI_GEOMETRY.band,
      alignItems: "center",
    }}
  >
    {[resolveIcon("minus")!, resolveIcon("square")!, resolveIcon("x")!].map(
      (Glyph, index) => (
        <div
          key={index}
          style={{
            width: 42,
            height: MINI_GEOMETRY.band,
            display: "grid",
            placeItems: "center",
            color: "var(--sat-text-muted)",
          }}
        >
          <Glyph size={11} />
        </div>
      ),
    )}
  </div>
);

/**
 * ThemePreviewCard — the real frame and ribbon around static stand-ins for the
 * three regions that would drag the feature graph into a modal: the file tree
 * (vault store + virtualizer), the editor (a CodeMirror instance), the status bar
 * (two store subscriptions).
 *
 * So the chrome here is not a drawing of the app — it *is* the app's chrome,
 * laid out by `WorkspaceFrame` at the window's own pixel sizes and zoomed to the
 * card. The replica parts are the ones that carry content; `MiniWorkspace` is
 * where a chrome change has to be mirrored, and the parity test pins the
 * geometry so it cannot drift silently.
 *
 * The card's affordance is a hit-surface button rather than a button root: a
 * <button> cannot legally contain the ribbon's real buttons. The miniature sits
 * below that overlay, `inert` and `aria-hidden`, so it never enters the tab order
 * or the accessibility tree.
 */
export const ThemePreviewCard: React.FC<ThemePreviewCardProps> = memo(
  ({
    theme,
    isSelected = false,
    onClick,
    className = "",
    width = MINI_CARD_WIDTH,
  }) => {
    // Narrow windows must still fit the fan, so the card scales instead of
    // overflowing: zoom is the only knob, geometry stays the window's.
    const zoom = width / MINI_GEOMETRY.width || BASE_ZOOM;
    return (
      <div
        data-theme={theme.id}
        data-theme-mode={theme.mode}
        style={{ width, height: Math.round(MINI_GEOMETRY.height * zoom) }}
        className={`relative block shrink-0 cursor-pointer overflow-hidden rounded-[10px] border text-left select-none transition-[border-color,box-shadow] duration-150 ${
          isSelected
            ? "border-[var(--sat-accent-fill)] ring-2 ring-[var(--sat-accent-fill)]/60 shadow-[0_18px_44px_-12px_rgba(0,0,0,0.65)]"
            : "border-[var(--sat-layout-border)] shadow-[0_10px_28px_-14px_rgba(0,0,0,0.6)] hover:border-[var(--sat-text-muted)]/40"
        } ${className}`}
      >
        {/* eslint-disable-next-line basalt/no-raw-button-in-apps -- Hit-surface overlay: a transparent button over the miniature opens the theme picker */}
        <button
          type="button"
          aria-label={`${theme.label} theme preview`}
          onClick={onClick}
          className="absolute inset-0 z-10 cursor-pointer border-0 bg-transparent p-0"
        />
        <div
          aria-hidden="true"
          inert
          style={{
            width: MINI_GEOMETRY.width,
            height: MINI_GEOMETRY.height,
            zoom,
            display: "flex",
            flexDirection: "column",
            background: "var(--sat-surface-1)",
            color: "var(--sat-text-primary)",
            fontFamily: "var(--sat-font-sans)",
            textAlign: "left",
          }}
        >
          <WorkspaceFrame
            className="h-full"
            ribbon={
              <Ribbon
                bandItem={RIBBON_TOP[0]}
                topItems={RIBBON_TOP.slice(1)}
                bottomItems={RIBBON_BOTTOM}
                activeId="search"
              />
            }
            leftDock={<MiniDock />}
            panes={<MiniPanes />}
            rightDock={null}
            captions={<MiniCaptions />}
            statusBar={<MiniStatusBar />}
          />
        </div>
      </div>
    );
  },
);

ThemePreviewCard.displayName = "ThemePreviewCard";
