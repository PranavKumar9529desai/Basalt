import { createElement, type ReactNode } from "react";

import { cn } from "../../lib/utils";
import { GLYPHS, type GlyphName } from "./glyphs";

export interface ObsidianIconProps {
  size?: number;
  stroke?: number;
  className?: string;
}

/**
 * Chrome icons whose glyph differs from Tabler, copied path-for-path from
 * Obsidian 1.14.4's vendored Lucide sprite (`app-1.14.4.js`, icon map).
 * Lucide is ISC-licensed.
 */
function ObsidianSvg({
  size = 16,
  stroke = 2,
  className,
  children,
}: ObsidianIconProps & { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("shrink-0", className)}
    >
      {children}
    </svg>
  );
}

/** `lucide-files` — the file-explorer glyph. */
export function FilesViewIcon(props: ObsidianIconProps) {
  return (
    <ObsidianSvg {...props}>
      <path d="M15 2h-4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8" />
      <path d="M16.706 2.706A2.4 2.4 0 0 0 15 2v5a1 1 0 0 0 1 1h5a2.4 2.4 0 0 0-.706-1.706z" />
      <path d="M5 7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 1.732-1" />
    </ObsidianSvg>
  );
}

/** `lucide-bookmark` — the saved-command glyph. */
export function BookmarkIcon({
  filled = false,
  ...props
}: ObsidianIconProps & { filled?: boolean }) {
  return (
    <ObsidianSvg {...props}>
      <path
        d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"
        fill={filled ? "currentColor" : "none"}
      />
    </ObsidianSvg>
  );
}

/** `lucide-links-coming-in` — the Backlinks glyph. */
export function BacklinksViewIcon(props: ObsidianIconProps) {
  return (
    <ObsidianSvg {...props}>
      <path d="M8.70467 12C8.21657 11.6404 7.81269 11.1817 7.52044 10.6549C7.22819 10.1281 7.0544 9.54553 7.01086 8.94677C6.96732 8.348 7.05504 7.74701 7.26808 7.18456C7.48112 6.62212 7.81449 6.11138 8.24558 5.68697L10.7961 3.17516C11.5978 2.41258 12.6716 1.99062 13.7861 2.00016C14.9007 2.0097 15.9668 2.44997 16.755 3.22615C17.5431 4.00234 17.9902 5.05233 17.9998 6.14998C18.0095 7.24763 17.5811 8.30511 16.8067 9.09467L15.9014 10" />
      <path d="M11.2953 8C11.7834 8.35957 12.1873 8.81831 12.4796 9.34512C12.7718 9.87192 12.9456 10.4545 12.9891 11.0532C13.0327 11.652 12.945 12.253 12.7319 12.8154C12.5189 13.3779 12.1855 13.8886 11.7544 14.313L9.20392 16.8248C8.40221 17.5874 7.32844 18.0094 6.21389 17.9998C5.09933 17.9903 4.03318 17.55 3.24504 16.7738C2.4569 15.9977 2.00985 14.9477 2.00016 13.85C1.99047 12.7524 2.41893 11.6949 3.19326 10.9053L4.09859 10" />
      <path d="M17 21L14 18L17 15" />
      <path d="M21 18H14" />
    </ObsidianSvg>
  );
}

/** `lucide-links-going-out` — the Outgoing links glyph (incoming with the arrow mirrored). */
export function OutgoingLinksViewIcon(props: ObsidianIconProps) {
  return (
    <ObsidianSvg {...props}>
      <path d="M8.70467 12C8.21657 11.6404 7.81269 11.1817 7.52044 10.6549C7.22819 10.1281 7.0544 9.54553 7.01086 8.94677C6.96732 8.348 7.05504 7.74701 7.26808 7.18456C7.48112 6.62212 7.81449 6.11138 8.24558 5.68697L10.7961 3.17516C11.5978 2.41258 12.6716 1.99062 13.7861 2.00016C14.9007 2.0097 15.9668 2.44997 16.755 3.22615C17.5431 4.00234 17.9902 5.05233 17.9998 6.14998C18.0095 7.24763 17.5811 8.30511 16.8067 9.09467L15.9014 10" />
      <path d="M11.2953 8C11.7834 8.35957 12.1873 8.81831 12.4796 9.34512C12.7718 9.87192 12.9456 10.4545 12.9891 11.0532C13.0327 11.652 12.945 12.253 12.7319 12.8154C12.5189 13.3779 12.1855 13.8886 11.7544 14.313L9.20392 16.8248C8.40221 17.5874 7.32844 18.0094 6.21389 17.9998C5.09933 17.9903 4.03318 17.55 3.24504 16.7738C2.4569 15.9977 2.00985 14.9477 2.00016 13.85C1.99047 12.7524 2.41893 11.6949 3.19326 10.9053L4.09859 10" />
      <path d="M18 21L21 18L18 15" />
      <path d="M14 18H21" />
    </ObsidianSvg>
  );
}

/** `lucide-tags` — the Tags glyph (two tags, plus the punch hole). */
export function TagsViewIcon(props: ObsidianIconProps) {
  return (
    <ObsidianSvg {...props}>
      <path d="M13.172 2a2 2 0 0 1 1.414.586l6.71 6.71a2.4 2.4 0 0 1 0 3.408l-4.592 4.592a2.4 2.4 0 0 1-3.408 0l-6.71-6.71A2 2 0 0 1 6 9.172V3a1 1 0 0 1 1-1z" />
      <path d="M2 7v6.172a2 2 0 0 0 .586 1.414l6.71 6.71a2.4 2.4 0 0 0 3.191.193" />
      <circle cx="10.5" cy="6.5" r=".5" fill="currentColor" stroke="none" />
    </ObsidianSvg>
  );
}

/** `lucide-git-fork` — the Graph glyph. */
export function GraphViewIcon(props: ObsidianIconProps) {
  return (
    <ObsidianSvg {...props}>
      <circle cx="12" cy="18" r="3" />
      <circle cx="6" cy="6" r="3" />
      <circle cx="18" cy="6" r="3" />
      <path d="M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9" />
      <path d="M12 12v3" />
    </ObsidianSvg>
  );
}

/** `lucide-layout-dashboard` — the Canvas glyph. */
export function CanvasViewIcon(props: ObsidianIconProps) {
  return (
    <ObsidianSvg {...props}>
      <rect x="3" y="3" width="7" height="9" rx="1" />
      <rect x="14" y="3" width="7" height="5" rx="1" />
      <rect x="14" y="12" width="7" height="9" rx="1" />
      <rect x="3" y="16" width="7" height="5" rx="1" />
    </ObsidianSvg>
  );
}

/** `lucide-calendar-days` — the Calendar glyph. */
export function CalendarViewIcon(props: ObsidianIconProps) {
  return (
    <ObsidianSvg {...props}>
      <path d="M8 2v4" />
      <path d="M16 2v4" />
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M3 10h18" />
      <path d="M8 14h.01" />
      <path d="M12 14h.01" />
      <path d="M16 14h.01" />
      <path d="M8 18h.01" />
      <path d="M12 18h.01" />
      <path d="M16 18h.01" />
    </ObsidianSvg>
  );
}

function GlyphSvg({
  name,
  ...props
}: ObsidianIconProps & { name: GlyphName }) {
  return (
    <ObsidianSvg {...props}>
      {GLYPHS[name].map(([tag, attrs], index) =>
        createElement(tag, { key: index, ...attrs }),
      )}
    </ObsidianSvg>
  );
}

/**
 * Shared inner SVG markup for Obsidian 1.14.4 icons that differ from Tabler.
 * Used both by React `<*ViewIcon>` components and imperative workspace DOM.
 */
export const OBSIDIAN_GLYPH_MARKUP = {
  files:
    '<path d="M15 2h-4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8"></path>' +
    '<path d="M16.706 2.706A2.4 2.4 0 0 0 15 2v5a1 1 0 0 0 1 1h5a2.4 2.4 0 0 0-.706-1.706z"></path>' +
    '<path d="M5 7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 1.732-1"></path>',
  bookmark: '<path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>',
  "links-coming-in":
    '<path d="M8.70467 12C8.21657 11.6404 7.81269 11.1817 7.52044 10.6549C7.22819 10.1281 7.0544 9.54553 7.01086 8.94677C6.96732 8.348 7.05504 7.74701 7.26808 7.18456C7.48112 6.62212 7.81449 6.11138 8.24558 5.68697L10.7961 3.17516C11.5978 2.41258 12.6716 1.99062 13.7861 2.00016C14.9007 2.0097 15.9668 2.44997 16.755 3.22615C17.5431 4.00234 17.9902 5.05233 17.9998 6.14998C18.0095 7.24763 17.5811 8.30511 16.8067 9.09467L15.9014 10"></path>' +
    '<path d="M11.2953 8C11.7834 8.35957 12.1873 8.81831 12.4796 9.34512C12.7718 9.87192 12.9456 10.4545 12.9891 11.0532C13.0327 11.652 12.945 12.253 12.7319 12.8154C12.5189 13.3779 12.1855 13.8886 11.7544 14.313L9.20392 16.8248C8.40221 17.5874 7.32844 18.0094 6.21389 17.9998C5.09933 17.9903 4.03318 17.55 3.24504 16.7738C2.4569 15.9977 2.00985 14.9477 2.00016 13.85C1.99047 12.7524 2.41893 11.6949 3.19326 10.9053L4.09859 10"></path>' +
    '<path d="M17 21L14 18L17 15"></path>' +
    '<path d="M21 18H14"></path>',
  "links-going-out":
    '<path d="M8.70467 12C8.21657 11.6404 7.81269 11.1817 7.52044 10.6549C7.22819 10.1281 7.0544 9.54553 7.01086 8.94677C6.96732 8.348 7.05504 7.74701 7.26808 7.18456C7.48112 6.62212 7.81449 6.11138 8.24558 5.68697L10.7961 3.17516C11.5978 2.41258 12.6716 1.99062 13.7861 2.00016C14.9007 2.0097 15.9668 2.44997 16.755 3.22615C17.5431 4.00234 17.9902 5.05233 17.9998 6.14998C18.0095 7.24763 17.5811 8.30511 16.8067 9.09467L15.9014 10"></path>' +
    '<path d="M11.2953 8C11.7834 8.35957 12.1873 8.81831 12.4796 9.34512C12.7718 9.87192 12.9456 10.4545 12.9891 11.0532C13.0327 11.652 12.945 12.253 12.7319 12.8154C12.5189 13.3779 12.1855 13.8886 11.7544 14.313L9.20392 16.8248C8.40221 17.5874 7.32844 18.0094 6.21389 17.9998C5.09933 17.9903 4.03318 17.55 3.24504 16.7738C2.4569 15.9977 2.00985 14.9477 2.00016 13.85C1.99047 12.7524 2.41893 11.6949 3.19326 10.9053L4.09859 10"></path>' +
    '<path d="M18 21L21 18L18 15"></path>' +
    '<path d="M14 18H21"></path>',
  tags:
    '<path d="M13.172 2a2 2 0 0 1 1.414.586l6.71 6.71a2.4 2.4 0 0 1 0 3.408l-4.592 4.592a2.4 2.4 0 0 1-3.408 0l-6.71-6.71A2 2 0 0 1 6 9.172V3a1 1 0 0 1 1-1z"></path>' +
    '<path d="M2 7v6.172a2 2 0 0 0 .586 1.414l6.71 6.71a2.4 2.4 0 0 0 3.191.193"></path>' +
    '<circle cx="10.5" cy="6.5" r=".5" fill="currentColor" stroke="none"></circle>',
  "git-fork":
    '<circle cx="12" cy="18" r="3"></circle>' +
    '<circle cx="6" cy="6" r="3"></circle>' +
    '<circle cx="18" cy="6" r="3"></circle>' +
    '<path d="M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9"></path>' +
    '<path d="M12 12v3"></path>',
  "layout-dashboard":
    '<rect x="3" y="3" width="7" height="9" rx="1"></rect>' +
    '<rect x="14" y="3" width="7" height="5" rx="1"></rect>' +
    '<rect x="14" y="12" width="7" height="9" rx="1"></rect>' +
    '<rect x="3" y="16" width="7" height="5" rx="1"></rect>',
  "calendar-days":
    '<path d="M8 2v4"></path>' +
    '<path d="M16 2v4"></path>' +
    '<rect x="3" y="4" width="18" height="18" rx="2"></rect>' +
    '<path d="M3 10h18"></path>' +
    '<path d="M8 14h.01"></path>' +
    '<path d="M12 14h.01"></path>' +
    '<path d="M16 14h.01"></path>' +
    '<path d="M8 18h.01"></path>' +
    '<path d="M12 18h.01"></path>' +
    '<path d="M16 18h.01"></path>',
  "calendar-check":
    '<path d="M8 2v4"></path>' +
    '<path d="M16 2v4"></path>' +
    '<rect x="3" y="4" width="18" height="18" rx="2"></rect>' +
    '<path d="M3 10h18"></path>' +
    '<path d="m9 16 2 2 4-4"></path>',
  "file-plus":
    '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"></path>' +
    '<path d="M14 2v4a2 2 0 0 0 2 2h4"></path>' +
    '<path d="M9 15h6"></path>' +
    '<path d="M12 18v-6"></path>',
  "book-template":
    '<path d="M15 2h-4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8"></path>' +
    '<path d="M16.706 2.706A2.4 2.4 0 0 0 15 2v5a1 1 0 0 0 1 1h5a2.4 2.4 0 0 0-.706-1.706z"></path>' +
    '<path d="M13 11h4"></path>' +
    '<path d="M13 14h4"></path>' +
    '<path d="M5 7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 1.732-1"></path>',
  search:
    '<circle cx="11" cy="11" r="8"></circle>' +
    '<path d="m21 21-4.3-4.3"></path>',
  settings:
    '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"></path>' +
    '<circle cx="12" cy="12" r="3"></circle>',
} as const;

export type ObsidianGlyphName = keyof typeof OBSIDIAN_GLYPH_MARKUP;

export function obsidianIconSvg(
  name: ObsidianGlyphName,
  size = 16,
  stroke = 2,
): string {
  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" ` +
    `stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" ` +
    `stroke-linejoin="round" aria-hidden="true">${OBSIDIAN_GLYPH_MARKUP[name]}</svg>`
  );
}

/** Obsidian's `sidebar-toggle-button-icon` (bar widens when expanded). */
export function dockToggleSvg(
  side: "left" | "right",
  expanded: boolean,
  size = 16,
): string {
  const transform = side === "right" ? ' style="transform: scale(-1, 1)"' : "";
  const barWidth = expanded ? 5.8 : 2;
  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" ` +
    `stroke="currentColor" stroke-width="2" stroke-linecap="round" ` +
    `stroke-linejoin="round" aria-hidden="true"${transform}>` +
    `<rect x="1" y="2" width="22" height="20" rx="4"></rect>` +
    `<rect x="4" y="5" width="${barWidth}" height="14" rx="2" fill="currentColor" stroke="none" class="workspace-dock-toggle-bar"></rect>` +
    `</svg>`
  );
}

/** `lucide-code-2` — the edit-block glyph. */
export function Code2Icon(props: ObsidianIconProps) {
  return <GlyphSvg name="code-2" {...props} />;
}

/** `lucide-zoom-in`. */
export function ZoomInIcon(props: ObsidianIconProps) {
  return <GlyphSvg name="zoom-in" {...props} />;
}

/** `lucide-zoom-out`. */
export function ZoomOutIcon(props: ObsidianIconProps) {
  return <GlyphSvg name="zoom-out" {...props} />;
}

/** `lucide-rotate-ccw` — reset. */
export function RotateCcwIcon(props: ObsidianIconProps) {
  return <GlyphSvg name="rotate-ccw" {...props} />;
}

/** `lucide-external-link`. */
export function ExternalLinkIcon(props: ObsidianIconProps) {
  return <GlyphSvg name="external-link" {...props} />;
}

/** `lucide-x`. */
export function XIcon(props: ObsidianIconProps) {
  return <GlyphSvg name="x" {...props} />;
}

/** `lucide-copy`. */
export function CopyIcon(props: ObsidianIconProps) {
  return <GlyphSvg name="copy" {...props} />;
}

/** `lucide-chevron-left`. */
export function ChevronLeftIcon(props: ObsidianIconProps) {
  return <GlyphSvg name="chevron-left" {...props} />;
}

/** `lucide-chevron-right`. */
export function ChevronRightIcon(props: ObsidianIconProps) {
  return <GlyphSvg name="chevron-right" {...props} />;
}
