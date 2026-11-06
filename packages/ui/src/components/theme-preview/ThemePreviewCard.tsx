import "../tabs/tab-chrome.css";
import {
  IconBookmark,
  IconCalendarEvent,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconColumns,
  IconDots,
  IconDotsVertical,
  IconFilePlus,
  IconFolder,
  IconFolderPlus,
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
import React, { memo } from "react";
import { Button } from "../ui/button";
import { BasaltMark } from "../brand";
import { ChevronRight, FileIcon, FolderIcon } from "../file-tree/icons";
import { HeaderBandRule } from "../header-band";
import { BookOpenIcon } from "../icons";

export interface ThemePreviewCardProps {
  /** Metadata of the theme to preview. */
  theme: ThemeMeta;
  /** Whether this card is currently selected / spotlighted in the carousel. */
  isSelected?: boolean;
  /** Optional click handler. */
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  /** Optional extra classes on the card container. */
  className?: string;
}

/**
 * ThemePreviewCard — Scoped miniature Basalt workspace window (ADR-001 / T1).
 *
 * Faithfully mirrors Basalt's real shell layout and exact CSS classes:
 * - Far left: Full-height Ribbon bar (`Ribbon.tsx`) with active accent indicator and BasaltMark
 * - Left column: File Explorer sidebar (`DockPanel.tsx` + `DockGroupStrip.tsx` + `FileTreeNode.tsx`)
 * - Center pane: TabsBar (`TabsBar.tsx` + `tab-chrome.css` with real `.sat-tab-active` chrome fillets),
 *   LeafHeader (`LeafHeader.tsx`), and `.cm-editor` live preview surface showcasing Basalt features
 * - Continuous header hairline: `HeaderBandRule` across dock and pane headers
 * - Status bar: Real `StatusBar.tsx` footer with "Ready", word count, character count, Ln/Col, and theme palette swatches
 */
export const ThemePreviewCard: React.FC<ThemePreviewCardProps> = memo(
  ({ theme, isSelected = false, onClick, className = "" }) => {
    return (
      <Button
        type="button"
        variant="ghost"
        data-theme={theme.id}
        data-theme-mode={theme.mode}
        onClick={onClick}
        style={{ contain: "layout paint" }}
        className={`relative w-[560px] sm:w-[680px] md:w-[760px] h-[370px] sm:h-[440px] md:h-[480px] rounded-2xl border flex flex-col text-left select-none overflow-hidden transition-[border-color] duration-150 cursor-pointer ${
          isSelected
            ? "border-[var(--sat-accent-primary)] ring-2 ring-[var(--sat-accent-primary)]/70 shadow-xl"
            : "border-[var(--sat-layout-border)] opacity-85 hover:opacity-100 hover:border-[var(--sat-text-muted)]/50 shadow-md"
        } bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] font-sans antialiased ${className}`}
      >
        {/* ── Main Workspace Layout: Ribbon | Explorer | Editor Pane (Grid matches Shell.tsx) ── */}
        <div className="grid flex-1 min-h-0 grid-cols-[auto_auto_1fr] grid-rows-[36px_1fr] overflow-hidden">
          {/* 1. Far-Left Ribbon Bar (matches Ribbon.tsx) */}
          <div className="col-start-1 row-span-full flex flex-col w-11 shrink-0 h-full border-r border-[var(--sat-layout-divider,var(--sat-layout-border))] bg-[var(--sat-surface-2)]">
            {/* Top toggle */}
            <div className="flex h-9 w-full items-center justify-center shrink-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]">
              <IconLayoutSidebarLeftCollapse size={16} stroke={2} />
            </div>

            {/* Quick access icons */}
            <div className="flex flex-col items-center mt-1.5 space-y-1">
              {/* Active Search button with accent pill indicator */}
              <div className="relative flex items-center justify-center py-2 w-full text-[var(--sat-text-primary)]">
                <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-6 bg-[var(--sat-accent-primary)] rounded-r-md" />
                <IconSearch size={16} stroke={2} />
              </div>
              <div className="relative flex items-center justify-center py-1.5 w-full text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]">
                <IconStar size={16} stroke={2} />
              </div>
              <div className="relative flex items-center justify-center py-1.5 w-full text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]">
                <IconSitemap size={16} stroke={2} />
              </div>
              <div className="relative flex items-center justify-center py-1.5 w-full text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]">
                <IconLayoutBoardSplit size={16} stroke={2} />
              </div>
              <div className="relative flex items-center justify-center py-1.5 w-full text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]">
                <IconCalendarEvent size={16} stroke={2} />
              </div>
              <div className="relative flex items-center justify-center py-1.5 w-full text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]">
                <IconPencil size={16} stroke={2} />
              </div>
            </div>

            {/* Bottom brand + settings */}
            <div className="flex flex-col items-center mt-auto mb-1.5 space-y-1">
              <div className="relative flex items-center justify-center py-1.5 w-full">
                <BasaltMark size="xs" className="w-4 h-4 opacity-80" />
              </div>
              <div className="relative flex items-center justify-center py-1.5 w-full text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]">
                <IconSettings size={16} stroke={2} />
              </div>
            </div>
          </div>

          {/* 2. HeaderBandRule across Dock and Panes (matches Shell.tsx) */}
          <HeaderBandRule className="col-start-2 -col-end-1 row-start-1 self-end z-10" />

          {/* 3. Left Dock (matches SideDock.tsx + DockGroupStrip.tsx + FileExplorerView) */}
          <div className="col-start-2 row-span-full w-48 shrink-0 bg-[var(--sat-surface-2)] border-r border-[var(--sat-layout-divider,var(--sat-layout-border))] flex flex-col min-h-0 overflow-hidden">
            {/* Dock Header Strip (matches DockGroupStrip.tsx + FileExplorerHeaderActions) */}
            <div className="h-9 shrink-0 flex items-center px-1.5 gap-0.5 bg-[var(--sat-surface-2)]">
              {/* Active Files dock tab */}
              <div className="relative flex h-7 w-7 items-center justify-center rounded bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]">
                <IconFolder size={14} stroke={2} />
              </div>
              {/* Inactive Search dock tab */}
              <div className="relative flex h-7 w-7 items-center justify-center rounded text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]">
                <IconSearch size={14} stroke={2} />
              </div>
              {/* Inactive Bookmarks dock tab */}
              <div className="relative flex h-7 w-7 items-center justify-center rounded text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]">
                <IconBookmark size={14} stroke={2} />
              </div>
              {/* Right dock header actions (matches FileExplorerHeaderActions) */}
              <div className="ml-auto flex items-center gap-0.5 text-[var(--sat-text-muted)]">
                <div className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]">
                  <IconFilePlus size={14} stroke={2} />
                </div>
                <div className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]">
                  <IconFolderPlus size={14} stroke={2} />
                </div>
              </div>
            </div>

            {/* File Tree Nodes */}
            <div className="flex-1 p-1 flex flex-col gap-0.5 text-[var(--sat-type-md)] overflow-hidden">
              {/* Folder 1: Daily */}
              <div className="h-6 px-1 flex items-center">
                <div className="group flex items-center w-full h-full text-left rounded-md px-1 font-normal text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] cursor-pointer">
                  <span className="w-3.5 flex items-center justify-center shrink-0 mr-1">
                    <ChevronRight className="w-3 h-3 rotate-90 text-[var(--sat-text-muted)]" />
                  </span>
                  <span className="mr-1.5 flex items-center shrink-0">
                    <FolderIcon />
                  </span>
                  <span className="truncate leading-6">Daily</span>
                </div>
              </div>

              {/* Folder 2: Excalidraw */}
              <div className="h-6 px-1 flex items-center">
                <div className="group flex items-center w-full h-full text-left rounded-md px-1 font-normal text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] cursor-pointer">
                  <span className="w-3.5 flex items-center justify-center shrink-0 mr-1">
                    <ChevronRight className="w-3 h-3 text-[var(--sat-text-muted)]" />
                  </span>
                  <span className="mr-1.5 flex items-center shrink-0">
                    <FolderIcon />
                  </span>
                  <span className="truncate leading-6">Excalidraw</span>
                </div>
              </div>

              {/* Folder 3: Architecture */}
              <div className="h-6 px-1 flex items-center">
                <div className="group flex items-center w-full h-full text-left rounded-md px-1 font-normal text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] cursor-pointer">
                  <span className="w-3.5 flex items-center justify-center shrink-0 mr-1">
                    <ChevronRight className="w-3 h-3 rotate-90 text-[var(--sat-text-muted)]" />
                  </span>
                  <span className="mr-1.5 flex items-center shrink-0">
                    <FolderIcon />
                  </span>
                  <span className="truncate leading-6">Architecture</span>
                </div>
              </div>

              {/* Active Selected File: Basalt Workspace */}
              <div className="h-6 px-1 flex items-center pl-3">
                <div className="group flex items-center w-full h-full text-left rounded-md px-1.5 bg-[color-mix(in_srgb,var(--sat-accent-primary)_12%,var(--sat-surface-2))] text-[var(--sat-text-primary)] font-medium cursor-pointer">
                  <span className="mr-1.5 flex items-center shrink-0">
                    <FileIcon />
                  </span>
                  <span className="truncate leading-6">
                    Basalt Workspace
                  </span>
                </div>
              </div>

              {/* Inactive File 1: Tantivy Search Index */}
              <div className="h-6 px-1 flex items-center pl-3">
                <div className="group flex items-center w-full h-full text-left rounded-md px-1.5 font-normal text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] cursor-pointer">
                  <span className="mr-1.5 flex items-center shrink-0">
                    <FileIcon />
                  </span>
                  <span className="truncate leading-6">
                    Tantivy Search Index
                  </span>
                </div>
              </div>

              {/* Inactive File 2: WASM Component Host */}
              <div className="h-6 px-1 flex items-center pl-3">
                <div className="group flex items-center w-full h-full text-left rounded-md px-1.5 font-normal text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] cursor-pointer">
                  <span className="mr-1.5 flex items-center shrink-0">
                    <FileIcon />
                  </span>
                  <span className="truncate leading-6">
                    WASM Component Host
                  </span>
                </div>
              </div>

              {/* Folder 4: Templates */}
              <div className="h-6 px-1 flex items-center">
                <div className="group flex items-center w-full h-full text-left rounded-md px-1 font-normal text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] cursor-pointer">
                  <span className="w-3.5 flex items-center justify-center shrink-0 mr-1">
                    <ChevronRight className="w-3 h-3 text-[var(--sat-text-muted)]" />
                  </span>
                  <span className="mr-1.5 flex items-center shrink-0">
                    <FolderIcon />
                  </span>
                  <span className="truncate leading-6">Templates</span>
                </div>
              </div>
            </div>
          </div>

          {/* 4. Center Editor Pane (TabBar + LeafHeader + .cm-editor Surface) */}
          <div className="col-start-3 row-span-full flex min-h-0 min-w-0 flex-col bg-[var(--sat-editor-background,var(--sat-surface-1))] overflow-hidden">
            {/* Tab Bar — Strictly matches TabsBar.tsx */}
            <div
              role="tablist"
              className="relative flex h-9 items-end gap-0 bg-[var(--sat-surface-2)] px-2"
            >
              <div className="relative flex-1 min-w-0 h-[calc(100%+2px)] overflow-hidden">
                <div className="flex h-full items-end gap-0 px-1">
                  {/* Inactive Tab 1 */}
                  <div className="group/item relative flex h-[34px] items-center gap-1.5 rounded-t-[6px] px-2.5 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)]/70 transition-colors select-none text-xs">
                    <IconSitemap size={14} stroke={2} />
                    <span className="truncate max-w-[70px]">Graph</span>
                  </div>

                  {/* Chrome hairline separator */}
                  <span className="h-3.5 w-px self-center bg-[var(--sat-layout-divider,var(--sat-layout-border))]" />

                  {/* Inactive Tab 2 */}
                  <div className="group/item relative flex h-[34px] items-center gap-1.5 rounded-t-[6px] px-2.5 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)]/70 transition-colors select-none text-xs">
                    <IconPencil size={14} stroke={2} />
                    <span className="truncate max-w-[90px]">
                      Architecture Drawing
                    </span>
                  </div>

                  {/* Active Tab — real Chrome concave fillets via .sat-tab-active */}
                  <div className="sat-tab-active z-20 relative flex h-[34px] items-center gap-2 rounded-t-[6px] px-3 text-[var(--sat-text-primary)] font-medium select-none text-xs">
                    <FileIcon />
                    <span className="truncate max-w-[170px]">
                      Basalt Workspace
                    </span>
                    <IconX
                      size={12}
                      stroke={2}
                      className="opacity-50 hover:opacity-100 ml-0.5"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-[1px] inset-x-0 h-[2.5px] bg-[var(--sat-editor-background)] z-30"
                    />
                  </div>

                  <span className="text-[var(--sat-text-muted)] px-1.5 pb-1 text-sm opacity-50 cursor-default">
                    +
                  </span>
                </div>
              </div>

              {/* Right Split Controls */}
              <div className="ml-auto self-center flex items-center gap-1.5 text-[var(--sat-text-muted)] opacity-70 pr-1">
                <IconColumns size={14} stroke={2} />
                <IconDots size={14} stroke={2} />
              </div>
            </div>

            {/* Leaf Header (Navigation & Breadcrumbs — matches LeafHeader.tsx) */}
            <div className="relative flex h-8 shrink-0 items-center gap-2 bg-[var(--sat-surface-1)] px-3 border-b border-[var(--sat-layout-divider,var(--sat-layout-border))]/60 text-xs">
              <div className="flex items-center gap-1 text-[var(--sat-text-muted)]">
                <IconChevronLeft
                  size={14}
                  className="opacity-60 cursor-default"
                />
                <IconChevronRight
                  size={14}
                  className="opacity-40 cursor-default"
                />
              </div>

              {/* Centered Note Title */}
              <div className="absolute inset-y-0 left-1/2 flex -translate-x-1/2 items-center justify-center pointer-events-none">
                <span className="truncate text-xs font-medium text-[var(--sat-text-primary)]">
                  Basalt Workspace
                </span>
              </div>

              {/* Right mode toggle + actions */}
              <div className="ml-auto flex items-center gap-1.5 text-[var(--sat-text-muted)]">
                <BookOpenIcon size={14} />
                <IconDotsVertical size={14} stroke={2} />
              </div>
            </div>

            {/* Main Editor Surface (showcases authentic Basalt features without frontmatter) */}
            <div className="flex-1 bg-[var(--sat-editor-background,var(--sat-surface-1))] p-4 sm:p-5 flex flex-col gap-3 overflow-hidden text-xs text-[var(--sat-text-primary)]">
              {/* Note Title (InlineTitle, ADR-016) */}
              <div className="border-b border-[var(--sat-layout-divider,var(--sat-layout-border))]/40 pb-2">
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-[var(--sat-text-primary)]">
                  Basalt Workspace
                </h1>
              </div>

              {/* Prose Content (matches editor.css headings & typography) */}
              <div className="flex flex-col gap-1 text-[var(--sat-type-sm)] leading-relaxed text-[var(--sat-text-muted)]">
                <p>
                  Obsidian-class desktop Markdown workspace powered by
                  Electron &amp; Rust. Engineered for sub-16ms typing latency
                  and instant search on 25k+ notes.
                </p>
                <h2 className="text-xs font-semibold text-[var(--sat-editor-heading2,var(--sat-text-primary))] mt-0.5">
                  Core Architectural Features
                </h2>
              </div>

              {/* Task Checklists (ADR-040) */}
              <div className="flex flex-col gap-1.5 text-[var(--sat-type-sm)] pl-0.5">
                <div className="flex items-center gap-2 text-[var(--sat-text-primary)]">
                  <span className="w-3.5 h-3.5 rounded flex items-center justify-center bg-[var(--sat-accent-primary)] text-white text-[var(--sat-type-xs)] shrink-0 font-bold">
                    <IconCheck size={10} stroke={3} />
                  </span>
                  <span>Single-Renderer CodeMirror 6 unified live preview</span>
                </div>
                <div className="flex items-center gap-2 text-[var(--sat-text-primary)]">
                  <span className="w-3.5 h-3.5 rounded flex items-center justify-center bg-[var(--sat-accent-primary)] text-white text-[var(--sat-type-xs)] shrink-0 font-bold">
                    <IconCheck size={10} stroke={3} />
                  </span>
                  <span>
                    Tantivy native full-text & Nucleo fuzzy search indexing
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[var(--sat-text-muted)]">
                  <span className="w-3.5 h-3.5 rounded border border-[var(--sat-layout-divider,var(--sat-layout-border))] bg-[var(--sat-surface-2)] shrink-0" />
                  <span>
                    Bidirectional link graph with WASM force simulation
                  </span>
                </div>
              </div>

              {/* Syntax-Highlighted Code Block (.cm-live-code + .sat-syntax-*) */}
              <div className="cm-live-code rounded-lg p-2.5 bg-[var(--sat-editor-code-bg,var(--sat-surface-2))] border border-[var(--sat-layout-divider,var(--sat-layout-border))] font-mono text-[var(--sat-type-xs)] leading-snug flex flex-col gap-0.5">
                <div>
                  <span className="sat-syntax-keyword text-[var(--sat-syntax-keyword,#c678dd)] font-semibold">
                    const
                  </span>{" "}
                  <span className="sat-syntax-variable text-[var(--sat-syntax-variable,#e06c75)]">
                    vault
                  </span>{" "}
                  <span className="sat-syntax-operator text-[var(--sat-syntax-operator,#abb2bf)]">
                    =
                  </span>{" "}
                  <span className="sat-syntax-keyword text-[var(--sat-syntax-keyword,#c678dd)]">
                    await
                  </span>{" "}
                  <span className="sat-syntax-function text-[var(--sat-syntax-function,#61afef)]">
                    openVault
                  </span>
                  <span className="sat-syntax-punctuation text-[var(--sat-syntax-punctuation,#abb2bf)]">
                    (
                  </span>
                  <span className="sat-syntax-string text-[var(--sat-syntax-string,#98c379)]">
                    "~/Notes"
                  </span>
                  <span className="sat-syntax-punctuation text-[var(--sat-syntax-punctuation,#abb2bf)]">
                    )
                  </span>
                  ;
                </div>
                <div>
                  <span className="sat-syntax-keyword text-[var(--sat-syntax-keyword,#c678dd)] font-semibold">
                    const
                  </span>{" "}
                  <span className="sat-syntax-variable text-[var(--sat-syntax-variable,#e06c75)]">
                    hits
                  </span>{" "}
                  <span className="sat-syntax-operator text-[var(--sat-syntax-operator,#abb2bf)]">
                    =
                  </span>{" "}
                  <span className="sat-syntax-variable text-[var(--sat-syntax-variable,#e06c75)]">
                    vault
                  </span>
                  <span className="sat-syntax-punctuation text-[var(--sat-syntax-punctuation,#abb2bf)]">
                    .
                  </span>
                  <span className="sat-syntax-function text-[var(--sat-syntax-function,#61afef)]">
                    search
                  </span>
                  <span className="sat-syntax-punctuation text-[var(--sat-syntax-punctuation,#abb2bf)]">
                    (
                  </span>
                  <span className="sat-syntax-string text-[var(--sat-syntax-string,#98c379)]">
                    "sub-16ms"
                  </span>
                  <span className="sat-syntax-punctuation text-[var(--sat-syntax-punctuation,#abb2bf)]">
                    )
                  </span>
                  ;
                </div>
                <div className="sat-syntax-comment text-[var(--sat-syntax-comment,#5c6370)] italic opacity-75 mt-0.5">
                  // Native Rust search engine with sub-150ms recall on 25k
                  notes
                </div>
              </div>

              {/* Note Callout */}
              <div className="border-l-2 border-[var(--sat-accent-primary)] pl-2.5 py-1.5 bg-[var(--sat-surface-2)]/60 text-[var(--sat-type-xs)] text-[var(--sat-text-primary)] rounded-r-md flex items-center gap-2">
                <IconInfoCircle
                  size={14}
                  stroke={2}
                  className="text-[var(--sat-accent-primary)] shrink-0"
                />
                <span>
                  Zero-AST SIMD scanner & decoupled background indexing
                  (ADR-034/046).
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ── Status Bar / Palette Swatches (StatusBar.tsx exact classes) ── */}
        <footer
          data-basalt-status-bar=""
          className="h-6 w-full shrink-0 flex items-center justify-between px-3 bg-[var(--sat-surface-1)] border-t border-[var(--sat-layout-border)] text-[var(--sat-type-xs)] text-[var(--sat-text-secondary)] select-none z-10"
        >
          <div className="flex items-center gap-3">
            <span className="text-[var(--sat-state-success,#10b981)] flex items-center gap-1 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--sat-state-success,#10b981)]" />
              Ready
            </span>
            <span className="text-[var(--sat-text-muted)]">358 words</span>
            <span className="text-[var(--sat-text-muted)]">
              2,517 characters
            </span>
          </div>

          <div className="flex items-center gap-3 text-[var(--sat-text-muted)]">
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
        </footer>
      </Button>
    );
  },
  (prev, next) =>
    prev.theme.id === next.theme.id && prev.isSelected === next.isSelected,
);
