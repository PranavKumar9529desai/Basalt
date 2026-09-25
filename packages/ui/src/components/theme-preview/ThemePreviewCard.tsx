import {
  IconCalendarEvent,
  IconCheck,
  IconColumns,
  IconDots,
  IconInfoCircle,
  IconLayoutBoardSplit,
  IconLayoutSidebarLeftCollapse,
  IconPencil,
  IconSearch,
  IconSettings,
  IconSitemap,
  IconStar,
  IconX,
} from "@tabler/icons-react";
import type { ThemeMeta } from "@workspace/theme/manifest";
import type React from "react";
import { ChevronRight, FileIcon, FolderIcon } from "../file-tree/icons";

export interface ThemePreviewCardProps {
  /** Metadata of the theme to preview. */
  theme: ThemeMeta;
  /** Whether this card is currently selected / spotlighted in the carousel. */
  isSelected?: boolean;
  /** Optional click handler. */
  onClick?: () => void;
  /** Optional extra classes on the card container. */
  className?: string;
}

/**
 * ThemePreviewCard — Scoped realistic miniature Basalt workspace window (ADR-002 / T1).
 *
 * Renders an ultra-detailed, high-fidelity micro-layout of Basalt styled dynamically
 * by scoping `data-theme={theme.id}` and `data-theme-mode={theme.mode}`.
 * Built 100% with Basalt's real SVG stroke icons (no toy emojis):
 * - Tabler stroke icons for Ribbon and Tabs
 * - Basalt FolderIcon, FileIcon, and ChevronRight for File Explorer
 * - ADR-022 Properties panel, Markdown Headings, Checklist Tasks, Syntax Code Block, and Status Bar
 */
export const ThemePreviewCard: React.FC<ThemePreviewCardProps> = ({
  theme,
  isSelected = false,
  onClick,
  className = "",
}) => {
  return (
    <button
      type="button"
      data-theme={theme.id}
      data-theme-mode={theme.mode}
      onClick={onClick}
      className={`relative w-[540px] sm:w-[660px] md:w-[740px] h-[360px] sm:h-[430px] md:h-[470px] rounded-2xl border flex flex-col text-left select-none overflow-hidden transition-all duration-300 cursor-pointer ${
        isSelected
          ? "border-[var(--sat-accent-primary)] shadow-[0_24px_70px_rgba(0,0,0,0.75)] ring-2 ring-[var(--sat-accent-primary)]/60"
          : "border-[var(--sat-layout-border)] shadow-2xl opacity-90 hover:opacity-100 hover:border-[var(--sat-text-muted)]/50"
      } bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] font-sans antialiased ${className}`}
    >
      {/* ── Window Title Bar / Tabs Strip ── */}
      <div className="h-8 shrink-0 px-3 bg-[var(--sat-surface-2)] border-b border-[var(--sat-layout-border)] flex items-center justify-between">
        {/* Left: macOS Traffic Dots & Nav arrows */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444]/90" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b]/90" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]/90" />
          </div>
          <div className="flex items-center gap-1.5 text-[var(--sat-text-muted)] opacity-60 text-xs">
            <span className="cursor-default">‹</span>
            <span className="cursor-default">›</span>
          </div>
        </div>

        {/* Center: Real Chrome Tabs */}
        <div className="flex items-center gap-1.5 h-full pt-1.5">
          {/* Inactive Tab 1 */}
          <div className="h-full px-2.5 text-[var(--sat-text-muted)] flex items-center gap-1.5 text-[11px] opacity-60">
            <IconSitemap size={12} stroke={1.5} />
            <span className="truncate max-w-[70px]">Graph</span>
          </div>

          {/* Inactive Tab 2 */}
          <div className="h-full px-2.5 text-[var(--sat-text-muted)] flex items-center gap-1.5 text-[11px] opacity-60">
            <IconPencil size={12} stroke={1.5} />
            <span className="truncate max-w-[80px]">test drawing 2</span>
          </div>

          {/* Active Tab */}
          <div className="h-full px-3 bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] rounded-t-[6px] border-t border-x border-[var(--sat-layout-border)] flex items-center gap-2 text-[11px] font-medium shadow-xs">
            <FileIcon />
            <span className="truncate max-w-[170px]">
              Asset Management Test Suite
            </span>
            <IconX
              size={11}
              stroke={2}
              className="opacity-50 hover:opacity-100"
            />
          </div>

          <span className="text-[var(--sat-text-muted)] px-1 text-xs opacity-50">
            +
          </span>
        </div>

        {/* Right Split Controls */}
        <div className="flex items-center gap-2 text-[var(--sat-text-muted)] opacity-70">
          <IconColumns size={13} stroke={1.5} />
          <IconDots size={13} stroke={1.5} />
        </div>
      </div>

      {/* ── Main Workspace Body: Ribbon + File Explorer + Editor Surface ── */}
      <div className="flex-1 flex overflow-hidden">
        {/* 1. Left Ribbon Bar */}
        <div className="w-9 shrink-0 bg-[var(--sat-surface-3)]/60 border-r border-[var(--sat-layout-border)] flex flex-col items-center justify-between py-2 text-[var(--sat-text-muted)]">
          <div className="flex flex-col items-center gap-3">
            <div className="text-[var(--sat-accent-primary)]">
              <IconLayoutSidebarLeftCollapse size={15} stroke={1.8} />
            </div>
            <div className="opacity-70 hover:opacity-100">
              <IconSearch size={15} stroke={1.8} />
            </div>
            <div className="opacity-70 hover:opacity-100">
              <IconStar size={15} stroke={1.8} />
            </div>
            <div className="opacity-70 hover:opacity-100">
              <IconSitemap size={15} stroke={1.8} />
            </div>
            <div className="opacity-70 hover:opacity-100">
              <IconLayoutBoardSplit size={15} stroke={1.8} />
            </div>
            <div className="opacity-70 hover:opacity-100">
              <IconCalendarEvent size={15} stroke={1.8} />
            </div>
            <div className="opacity-70 hover:opacity-100">
              <IconPencil size={15} stroke={1.8} />
            </div>
          </div>
          <div className="flex flex-col items-center gap-2 opacity-70 hover:opacity-100">
            <IconSettings size={15} stroke={1.8} />
          </div>
        </div>

        {/* 2. Left File Explorer Sidebar */}
        <div className="w-44 shrink-0 bg-[var(--sat-surface-2)] border-r border-[var(--sat-layout-border)] p-2 flex flex-col gap-1 text-[10.5px] overflow-hidden">
          <div className="flex items-center justify-between px-1 text-[9px] uppercase tracking-wider text-[var(--sat-text-muted)] font-semibold mb-1">
            <span>Explorer</span>
            <div className="flex items-center gap-1 opacity-70">
              <FolderIcon />
            </div>
          </div>

          <div className="flex flex-col gap-0.5 overflow-hidden">
            {/* Folder 1: Daily */}
            <div className="px-1 py-0.5 flex items-center gap-1.5 text-[var(--sat-text-muted)]">
              <ChevronRight className="w-2.5 h-2.5 opacity-60 rotate-90" />
              <FolderIcon />
              <span>Daily</span>
            </div>

            {/* Folder 2: Excalidraw */}
            <div className="px-1 py-0.5 flex items-center gap-1.5 text-[var(--sat-text-muted)]">
              <ChevronRight className="w-2.5 h-2.5 opacity-60" />
              <FolderIcon />
              <span>Excalidraw</span>
            </div>

            {/* Folder 3: Research */}
            <div className="px-1 py-0.5 flex items-center gap-1.5 text-[var(--sat-text-muted)]">
              <ChevronRight className="w-2.5 h-2.5 opacity-60 rotate-90" />
              <FolderIcon />
              <span>Research</span>
            </div>

            {/* Active Selected File */}
            <div className="px-2 py-1 ml-2.5 rounded bg-[var(--sat-accent-primary)]/15 text-[var(--sat-accent-primary)] font-semibold flex items-center gap-1.5 border border-[var(--sat-accent-primary)]/30">
              <FileIcon />
              <span className="truncate">Asset Management Test Suite</span>
            </div>

            {/* Inactive File 1 */}
            <div className="px-2 py-0.5 ml-2.5 flex items-center gap-1.5 text-[var(--sat-text-muted)]">
              <FileIcon />
              <span className="truncate">Book that I should read</span>
            </div>

            {/* Inactive File 2 */}
            <div className="px-2 py-0.5 ml-2.5 flex items-center gap-1.5 text-[var(--sat-text-muted)]">
              <FileIcon />
              <span className="truncate">DQL Query Test Reference</span>
            </div>

            {/* Folder 4: Templates */}
            <div className="px-1 py-0.5 flex items-center gap-1.5 text-[var(--sat-text-muted)]">
              <ChevronRight className="w-2.5 h-2.5 opacity-60" />
              <FolderIcon />
              <span>Templates</span>
            </div>
          </div>
        </div>

        {/* 3. Main Editor Surface */}
        <div className="flex-1 bg-[var(--sat-surface-1)] p-4 sm:p-5 flex flex-col gap-3 overflow-hidden">
          {/* Note Title */}
          <div className="border-b border-[var(--sat-layout-border)]/60 pb-2">
            <h1 className="text-sm sm:text-base md:text-lg font-bold tracking-tight text-[var(--sat-text-primary)]">
              Asset Management Test Suite
            </h1>
          </div>

          {/* Properties / Frontmatter Box (ADR-022) */}
          <div className="rounded-lg p-2.5 bg-[var(--sat-surface-2)]/60 border border-[var(--sat-layout-border)] flex flex-col gap-1.5 text-[9.5px]">
            <div className="flex items-center gap-1 text-[var(--sat-text-muted)] font-medium">
              <ChevronRight className="w-2.5 h-2.5 opacity-70 rotate-90" />
              <span>Properties</span>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 pl-2 text-[9px]">
              <div className="flex items-center gap-1.5">
                <span className="text-[var(--sat-text-muted)]">tags:</span>
                <span className="px-1.5 py-0.2 rounded bg-[var(--sat-accent-primary)]/15 text-[var(--sat-accent-primary)] font-medium">
                  #asset
                </span>
                <span className="px-1.5 py-0.2 rounded bg-[var(--sat-surface-3)] text-[var(--sat-text-muted)] border border-[var(--sat-layout-border)]">
                  #core
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[var(--sat-text-muted)]">status:</span>
                <span className="text-[var(--sat-state-success,#10b981)] font-medium">
                  active
                </span>
              </div>
            </div>
          </div>

          {/* Prose Content */}
          <div className="flex flex-col gap-1.5 text-[10.5px] leading-relaxed text-[var(--sat-text-muted)]">
            <p>
              Real images and assets render inline smoothly with sub-16ms input
              latency.
            </p>
            <h2 className="text-xs font-semibold text-[var(--sat-text-primary)] mt-0.5">
              1. Exact path embed — ![[path.ext]]
            </h2>
          </div>

          {/* Task Checklists (ADR-048) */}
          <div className="flex flex-col gap-1.5 text-[9.5px] pl-1">
            <div className="flex items-center gap-2 text-[var(--sat-text-primary)]">
              <span className="w-3.5 h-3.5 rounded flex items-center justify-center bg-[var(--sat-accent-primary)] text-white text-[9px]">
                <IconCheck size={10} stroke={3} />
              </span>
              <span>High-performance Tantivy search indexing</span>
            </div>
            <div className="flex items-center gap-2 text-[var(--sat-text-muted)]">
              <span className="w-3.5 h-3.5 rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]" />
              <span>WASM component sandbox plugin host</span>
            </div>
          </div>

          {/* Syntax-Highlighted Code Block */}
          <div className="rounded-lg p-2.5 bg-[var(--sat-surface-2)] border border-[var(--sat-layout-border)] font-mono text-[9px] leading-snug flex flex-col gap-0.5">
            <div>
              <span className="text-[var(--sat-accent-primary)] font-semibold">
                const
              </span>{" "}
              <span className="text-[var(--sat-text-primary)]">
                vaultAsset
              </span>{" "}
              ={" "}
              <span className="text-[var(--sat-state-success,#10b981)]">
                await
              </span>{" "}
              <span className="text-[var(--sat-text-primary)]">
                loadMedia("diagram.png");
              </span>
            </div>
            <div className="text-[var(--sat-text-muted)] opacity-70">
              // sub-16ms single-renderer CM6 live preview pipeline
            </div>
          </div>

          {/* Note Callout */}
          <div className="border-l-2 border-[var(--sat-accent-primary)] pl-2 py-1 bg-[var(--sat-surface-2)]/50 text-[9.5px] text-[var(--sat-text-primary)] rounded-r flex items-center gap-1.5">
            <IconInfoCircle
              size={12}
              stroke={2}
              className="text-[var(--sat-accent-primary)] shrink-0"
            />
            <span>
              Sub-800ms Time-to-Interactive benchmark verified on 25k notes.
            </span>
          </div>
        </div>
      </div>

      {/* ── Status Bar / Palette Swatches ── */}
      <div className="h-6 shrink-0 px-3 bg-[var(--sat-surface-3)] border-t border-[var(--sat-layout-border)] flex items-center justify-between text-[9px] text-[var(--sat-text-muted)]">
        <div className="flex items-center gap-3">
          <span className="text-[var(--sat-state-success,#10b981)] flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--sat-state-success,#10b981)]" />
            Ready
          </span>
          <span>358 words</span>
          <span>2,517 characters</span>
        </div>

        <div className="flex items-center gap-3">
          <span>Ln 14, Col 2</span>
          <span>UTF-8</span>
          {/* 4-Color Palette Swatch Dots */}
          <div
            className="flex items-center gap-1 ml-1"
            title="Theme colorway swatches"
          >
            <span
              className="w-2.5 h-2.5 rounded-full border border-black/20"
              style={{ backgroundColor: "var(--sat-surface-1)" }}
            />
            <span
              className="w-2.5 h-2.5 rounded-full border border-black/20"
              style={{ backgroundColor: "var(--sat-surface-2)" }}
            />
            <span
              className="w-2.5 h-2.5 rounded-full border border-black/20"
              style={{ backgroundColor: "var(--sat-accent-primary)" }}
            />
            <span
              className="w-2.5 h-2.5 rounded-full border border-black/20"
              style={{ backgroundColor: "var(--sat-text-primary)" }}
            />
          </div>
        </div>
      </div>
    </button>
  );
};
