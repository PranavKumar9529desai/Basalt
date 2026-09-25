import type { ThemeMeta } from "@workspace/theme/manifest";
import type React from "react";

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
 * ThemePreviewCard — Scoped miniature Basalt workspace window (ADR-002 / T1).
 *
 * Renders a crisp micro-layout of Basalt styled dynamically by scoping
 * `data-theme={theme.id}` and `data-theme-mode={theme.mode}`.
 * Zero business logic, zero heavy editor instances, pure presentational CSS.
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
      className={`relative w-[340px] h-[225px] sm:w-[380px] sm:h-[240px] rounded-xl border flex flex-col text-left select-none overflow-hidden transition-all duration-200 cursor-pointer ${
        isSelected
          ? "border-[var(--sat-accent-primary)] shadow-[0_0_24px_rgba(0,0,0,0.45)] ring-2 ring-[var(--sat-accent-primary)]/50"
          : "border-[var(--sat-layout-border)] shadow-xl hover:border-[var(--sat-text-muted)]/50"
      } bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] font-sans antialiased ${className}`}
    >
      {/* ── Window Title Bar / Mock Tab Strip ── */}
      <div className="h-7 shrink-0 px-2.5 bg-[var(--sat-surface-2)] border-b border-[var(--sat-layout-border)] flex items-center justify-between">
        {/* Left: Window Traffic Dots */}
        <div className="flex items-center gap-1.5 w-12">
          <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444]/80 opacity-80" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b]/80 opacity-80" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]/80 opacity-80" />
        </div>

        {/* Center: Tabs */}
        <div className="flex items-center gap-1 h-full pt-1">
          {/* Active Tab */}
          <div className="h-full px-2.5 bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] border-t-2 border-t-[var(--sat-accent-primary)] rounded-t flex items-center gap-1.5 text-[10px] font-medium shadow-sm">
            <svg
              className="w-3 h-3 text-[var(--sat-accent-primary)]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
            </svg>
            <span className="truncate max-w-[90px]">Architecture.md</span>
            <span className="text-[9px] opacity-40 hover:opacity-100">×</span>
          </div>

          {/* Inactive Tab */}
          <div className="h-full px-2 text-[var(--sat-text-muted)] flex items-center gap-1 text-[10px] opacity-70">
            <span className="truncate max-w-[70px]">Daily.md</span>
          </div>
        </div>

        {/* Right balance spacer */}
        <div className="w-12 flex justify-end">
          <span className="text-[9px] text-[var(--sat-text-muted)] font-mono">
            {theme.mode}
          </span>
        </div>
      </div>

      {/* ── Workspace Split: Mini Sidebar + Editor ── */}
      <div className="flex-1 flex overflow-hidden">
        {/* Mini Ribbon & Sidebar */}
        <div className="w-28 shrink-0 bg-[var(--sat-surface-2)] border-r border-[var(--sat-layout-border)] p-1.5 flex flex-col gap-0.5 text-[9.5px]">
          {/* Section header */}
          <div className="px-1 text-[8.5px] uppercase tracking-wider text-[var(--sat-text-muted)] font-semibold mb-0.5">
            Explorer
          </div>

          {/* Folder 1 */}
          <div className="px-1 py-0.5 flex items-center gap-1 text-[var(--sat-text-muted)]">
            <span>▾</span>
            <span>📁 notes</span>
          </div>

          {/* Active File */}
          <div className="px-1.5 py-0.5 ml-2.5 rounded bg-[var(--sat-accent-primary)]/15 text-[var(--sat-accent-primary)] font-medium flex items-center gap-1">
            <span>📄</span>
            <span className="truncate">Architecture</span>
          </div>

          {/* Inactive File */}
          <div className="px-1.5 py-0.5 ml-2.5 flex items-center gap-1 text-[var(--sat-text-muted)]">
            <span>📄</span>
            <span className="truncate">Roadmap</span>
          </div>

          {/* Folder 2 */}
          <div className="px-1 py-0.5 flex items-center gap-1 text-[var(--sat-text-muted)]">
            <span>▸</span>
            <span>📁 templates</span>
          </div>
        </div>

        {/* Mini Editor Surface */}
        <div className="flex-1 bg-[var(--sat-surface-1)] p-3 flex flex-col gap-2 overflow-hidden">
          {/* Note Title */}
          <div className="flex items-baseline justify-between border-b border-[var(--sat-layout-border)]/60 pb-1">
            <h1 className="text-[12px] font-bold tracking-tight text-[var(--sat-text-primary)]">
              Basalt Architecture
            </h1>
            <div className="flex items-center gap-1">
              <span className="text-[8px] px-1 py-0.2 rounded bg-[var(--sat-surface-3)] text-[var(--sat-text-muted)] border border-[var(--sat-layout-border)]">
                v1.0
              </span>
              <span className="text-[8px] px-1 py-0.2 rounded bg-[var(--sat-accent-primary)]/20 text-[var(--sat-accent-primary)] font-medium">
                #core
              </span>
            </div>
          </div>

          {/* Prose preview */}
          <p className="text-[9.5px] text-[var(--sat-text-muted)] leading-relaxed line-clamp-1">
            Sub-16ms latency with desktop-tier Tantivy search and single-renderer CM6.
          </p>

          {/* Mini Code Block */}
          <div className="rounded p-1.5 bg-[var(--sat-surface-2)] border border-[var(--sat-layout-border)] font-mono text-[8.5px] leading-tight flex flex-col gap-0.5">
            <div>
              <span className="text-[var(--sat-accent-primary)] font-semibold">
                const
              </span>{" "}
              <span className="text-[var(--sat-text-primary)]">workspace</span> ={" "}
              <span className="text-[var(--sat-state-success,#10b981)]">
                "Basalt"
              </span>
              ;
            </div>
            <div className="text-[var(--sat-text-muted)] opacity-80">
              // native WASM runtime
            </div>
          </div>

          {/* Mini Callout */}
          <div className="border-l-2 border-[var(--sat-accent-primary)] pl-1.5 py-0.5 bg-[var(--sat-surface-2)]/50 text-[8.5px] text-[var(--sat-text-primary)] rounded-r flex items-center gap-1">
            <span className="text-[var(--sat-accent-primary)]">💡</span>
            <span className="truncate">Sub-800ms TTI benchmark</span>
          </div>
        </div>
      </div>

      {/* ── Status Bar / Palette Swatches ── */}
      <div className="h-5 shrink-0 px-2.5 bg-[var(--sat-surface-3)] border-t border-[var(--sat-layout-border)] flex items-center justify-between text-[8.5px] text-[var(--sat-text-muted)]">
        <div className="flex items-center gap-2">
          <span>● 428 words</span>
          <span>UTF-8</span>
        </div>

        {/* 4-Color Palette Swatch Dots */}
        <div className="flex items-center gap-1" title="Theme colorway swatches">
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
    </button>
  );
};
