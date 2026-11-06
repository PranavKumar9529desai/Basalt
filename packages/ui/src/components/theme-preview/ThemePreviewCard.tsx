import {
  IconCalendarEvent,
  IconChevronLeft,
  IconChevronRight,
  IconDots,
  IconFilePlus,
  IconFolderPlus,
  IconLayoutBoardSplit,
  IconLayoutSidebarLeftCollapse,
  IconMinus,
  IconPencil,
  IconPlus,
  IconSearch,
  IconSettings,
  IconSitemap,
  IconSortAscending,
  IconStar,
  IconSquare,
  IconX,
} from "@tabler/icons-react";
import type { ThemeMeta } from "@workspace/theme/manifest";
import React, { memo } from "react";
import { FileIcon, FolderIcon } from "../file-tree/icons";
import "../tabs/tab-chrome.css";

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

/** Logical window size the miniature is authored at, then zoomed to the card. */
const WINDOW_WIDTH = 1180;
const WINDOW_HEIGHT = 700;
const CARD_WIDTH = 720;
/** Chromium-only `zoom` keeps text crisp (a transform: scale() blurs it). */
const ZOOM = CARD_WIDTH / WINDOW_WIDTH;

const RIBBON = 44;
const DOCK = 280;
const BAND = 40;
const TAB = 35;
const LEAF_HEADER = 34;
const STATUS = 18;
const ROW = 24;

/**
 * Static role pairs. Building the token name from a template would hide it from
 * `check-tokens`, which scans for literal `var(--sat-*)` references.
 */
const ROLE = {
  compact: {
    fontSize: "var(--sat-type-compact)",
    letterSpacing: "var(--sat-type-compact-tracking)",
  },
  body: {
    fontSize: "var(--sat-type-body)",
    letterSpacing: "var(--sat-type-body-tracking)",
  },
  label: {
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
  },
} as const;

const TREE = [
  { kind: "folder", label: "Daily", depth: 0, open: true },
  { kind: "folder", label: "Architecture", depth: 0, open: false },
  { kind: "folder", label: "Research", depth: 0, open: true },
  { kind: "note", label: "Basalt Workspace", depth: 1, selected: true },
  { kind: "note", label: "Tantivy Search Index", depth: 1 },
  { kind: "note", label: "WASM Component Host", depth: 1 },
  { kind: "note", label: "Theme Tokens", depth: 1 },
  { kind: "folder", label: "Templates", depth: 0, open: false },
] as const;

/**
 * ThemePreviewCard — a miniature of the real window, not a drawing of one.
 *
 * Every dimension here is the app's own (`--sat-chrome-*`), the miniature is
 * authored at full size and zoomed, and the content is the note structure the
 * editor actually renders. That is what separates a preview from a cartoon: one
 * uniform scale, real chrome proportions, real icon sizes, no invented badges.
 *
 * The card carries `data-theme`, and `globals.css` re-declares alias-derived
 * roles under `[data-theme]`, so heading/tag/table colours resolve against the
 * previewed palette instead of the live one.
 */
export const ThemePreviewCard: React.FC<ThemePreviewCardProps> = memo(
  ({ theme, isSelected = false, onClick, className = "" }) => {
    return (
      <button
        type="button"
        data-theme={theme.id}
        data-theme-mode={theme.mode}
        onClick={onClick}
        style={{ width: CARD_WIDTH, height: Math.round(WINDOW_HEIGHT * ZOOM) }}
        className={`relative block shrink-0 overflow-hidden rounded-[10px] border text-left select-none transition-[border-color,box-shadow,transform] duration-150 ${
          isSelected
            ? "border-[var(--sat-accent-primary)] ring-2 ring-[var(--sat-accent-primary)]/60 shadow-[0_18px_44px_-12px_rgba(0,0,0,0.65)]"
            : "border-[var(--sat-layout-border)] shadow-[0_10px_28px_-14px_rgba(0,0,0,0.6)] hover:border-[var(--sat-text-muted)]/40"
        } ${className}`}
      >
        <div
          style={{
            width: WINDOW_WIDTH,
            height: WINDOW_HEIGHT,
            zoom: ZOOM,
            display: "grid",
            gridTemplateColumns: `${RIBBON}px ${DOCK}px minmax(0, 1fr)`,
            gridTemplateRows: `${BAND}px minmax(0, 1fr)`,
            background: "var(--sat-surface-1)",
            color: "var(--sat-text-primary)",
            fontFamily: "var(--sat-font-sans)",
            lineHeight: 1.3,
            textAlign: "left",
          }}
        >
          {/* ribbon */}
          <div
            style={{
              gridColumn: 1,
              gridRow: "span 2",
              background: "var(--sat-surface-2)",
              borderRight: "1px solid var(--sat-layout-divider)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              paddingTop: 9,
              gap: 3,
            }}
          >
            <IconLayoutSidebarLeftCollapse size={17} color="var(--sat-text-muted)" />
            <div style={{ height: 6 }} />
            {[
              { icon: IconSearch, active: true },
              { icon: IconStar, active: false },
              { icon: IconSitemap, active: false },
              { icon: IconLayoutBoardSplit, active: false },
              { icon: IconCalendarEvent, active: false },
              { icon: IconPencil, active: false },
            ].map((item, index) => (
              <div
                key={index}
                style={{
                  position: "relative",
                  width: RIBBON,
                  height: 30,
                  display: "grid",
                  placeItems: "center",
                  color: item.active ? "var(--sat-text-primary)" : "var(--sat-text-muted)",
                }}
              >
                {item.active && (
                  <span
                    style={{
                      position: "absolute",
                      left: 0,
                      top: 6,
                      bottom: 6,
                      width: 2,
                      borderRadius: "0 2px 2px 0",
                      background: "var(--sat-accent-primary)",
                    }}
                  />
                )}
                <item.icon size={17} />
              </div>
            ))}
            <div style={{ flex: 1 }} />
            <IconSettings size={17} color="var(--sat-text-muted)" style={{ marginBottom: 10 }} />
          </div>

          {/* tab strip / title bar */}
          <div
            style={{
              gridColumn: "2 / -1",
              gridRow: 1,
              display: "flex",
              alignItems: "flex-end",
              background: "var(--sat-surface-2)",
              borderBottom: "1px solid var(--sat-layout-divider)",
              paddingLeft: 8,
              gap: 2,
            }}
          >
            <div
              className="sat-tab-active"
              style={{
                height: TAB,
                display: "flex",
                alignItems: "center",
                gap: 7,
                padding: "0 10px",
                color: "var(--sat-text-primary)",
                ...ROLE.compact,
              }}
            >
              <FileIcon />
              <span>Basalt Workspace</span>
              <IconX size={12} color="var(--sat-text-muted)" />
            </div>
            <div
              style={{
                height: TAB,
                display: "flex",
                alignItems: "center",
                gap: 7,
                padding: "0 10px",
                color: "var(--sat-text-muted)",
                ...ROLE.compact,
              }}
            >
              <IconSitemap size={13} />
              <span>Architecture Drawing</span>
            </div>
            <div style={{ display: "grid", placeItems: "center", width: 22, height: TAB, color: "var(--sat-text-muted)" }}>
              <IconPlus size={13} />
            </div>

            <div style={{ flex: 1 }} />

            {/* window controls, 42px each — the real caption gutter */}
            <div style={{ display: "flex", height: BAND, alignItems: "center" }}>
              {[IconMinus, IconSquare, IconX].map((Glyph, index) => (
                <div
                  key={index}
                  style={{
                    width: 42,
                    height: BAND,
                    display: "grid",
                    placeItems: "center",
                    color: "var(--sat-text-muted)",
                  }}
                >
                  <Glyph size={11} />
                </div>
              ))}
            </div>
          </div>

          {/* dock */}
          <div
            style={{
              gridColumn: 2,
              gridRow: 2,
              background: "var(--sat-surface-2)",
              borderRight: "1px solid var(--sat-layout-divider)",
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
            }}
          >
            <div
              style={{
                height: BAND,
                display: "flex",
                alignItems: "center",
                gap: 2,
                padding: "0 8px",
                borderBottom: "1px solid var(--sat-layout-divider)",
              }}
            >
              {[
                { icon: IconFilePlus },
                { icon: IconFolderPlus },
                { icon: IconSortAscending },
                { icon: IconLayoutSidebarLeftCollapse },
              ].map((item, index) => (
                <div
                  key={index}
                  style={{
                    width: 26,
                    height: 24,
                    display: "grid",
                    placeItems: "center",
                    borderRadius: 5,
                    background: index === 0 ? "var(--sat-surface-3)" : "transparent",
                    color: index === 0 ? "var(--sat-text-primary)" : "var(--sat-text-muted)",
                  }}
                >
                  <item.icon size={14} />
                </div>
              ))}
            </div>

            <div style={{ padding: "0 6px", display: "flex", flexDirection: "column", gap: 1 }}>
              {TREE.map((node) => (
                <div
                  key={node.label}
                  style={{
                    height: ROW,
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    paddingLeft: 6 + node.depth * 16,
                    paddingRight: 6,
                    borderRadius: 5,
                    background: "selected" in node ? "color-mix(in srgb, var(--sat-accent-primary) 14%, var(--sat-surface-2))" : "transparent",
                    color:
                      "selected" in node
                        ? "var(--sat-text-primary)"
                        : node.kind === "folder"
                          ? "var(--sat-text-secondary)"
                          : "var(--sat-text-muted)",
                    fontWeight: "selected" in node ? 600 : 400,
                    ...ROLE.body,
                  }}
                >
                  {node.kind === "folder" ? (
                    <IconChevronRight
                      size={11}
                      style={{ transform: "open" in node && node.open ? "rotate(90deg)" : undefined, flexShrink: 0 }}
                    />
                  ) : (
                    <span style={{ width: 11, flexShrink: 0 }} />
                  )}
                  {node.kind === "folder" ? <FolderIcon /> : <FileIcon />}
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {node.label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* pane */}
          <div
            style={{
              gridColumn: 3,
              gridRow: 2,
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
              background: "var(--sat-editor-background)",
            }}
          >
            <div
              style={{
                height: LEAF_HEADER,
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "0 12px",
                borderBottom: "1px solid var(--sat-layout-divider)",
                color: "var(--sat-text-muted)",
                ...ROLE.compact,
              }}
            >
              <IconChevronLeft size={13} />
              <IconChevronRight size={13} style={{ opacity: 0.5 }} />
              <span style={{ position: "absolute", left: "50%", transform: "translateX(-50%)", color: "var(--sat-text-secondary)" }}>
                Basalt Workspace
              </span>
              <div style={{ flex: 1 }} />
              <IconDots size={13} />
            </div>

            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflow: "hidden",
                padding: "20px 36px",
                fontFamily: "var(--sat-font-prose)",
                fontSize: "var(--sat-editor-font-size)",
                lineHeight: "var(--sat-type-leading-prose)",
              }}
            >
              <div style={{ maxWidth: "var(--sat-editor-readable-width)", margin: "0 auto" }}>
                <div
                  style={{
                    fontSize: "var(--sat-editor-title-size)",
                    fontWeight: "var(--sat-editor-title-weight)",
                    lineHeight: "var(--sat-editor-title-line-height)",
                    color: "var(--sat-text-primary)",
                    marginBottom: 14,
                  }}
                >
                  Basalt Workspace
                </div>
                <p style={{ margin: "0 0 12px", color: "var(--sat-text-primary)" }}>
                  Obsidian-class desktop Markdown workspace powered by Electron and a Rust core,
                  engineered for sub-16ms input latency.
                </p>
                <div
                  style={{
                    fontSize: "var(--sat-editor-h2-size)",
                    fontWeight: "var(--sat-editor-h2-weight)",
                    lineHeight: "var(--sat-editor-h2-line-height)",
                    letterSpacing: "var(--sat-editor-h2-letter-spacing)",
                    color: "var(--sat-editor-heading2)",
                    margin: "18px 0 8px",
                  }}
                >
                  Core Architectural Features
                </div>
                <ul style={{ margin: "0 0 14px", paddingLeft: 2, listStyle: "none", color: "var(--sat-text-primary)" }}>
                  {[
                    ["Single-Renderer", " CodeMirror 6 unified live preview"],
                    ["Tantivy", " native full-text and Nucleo fuzzy search"],
                    ["WASM", " force simulation for the link graph"],
                  ].map(([name, rest]) => (
                    <li key={name} style={{ marginBottom: 4, paddingLeft: 16, textIndent: -16 }}>
                      <span style={{ color: "var(--sat-list-bullet-color)", display: "inline-block", width: 16 }}>•</span>
                      <strong style={{ fontWeight: 600 }}>{name}</strong>
                      {rest}
                    </li>
                  ))}
                </ul>
                <div
                  style={{
                    background: "var(--sat-editor-code-bg)",
                    border: "1px solid var(--sat-layout-divider)",
                    borderRadius: 7,
                    padding: "10px 12px",
                    fontFamily: "var(--sat-font-mono)",
                    fontSize: "var(--sat-type-compact)",
                    lineHeight: 1.55,
                    color: "var(--sat-text-secondary)",
                  }}
                >
                  <div>
                    <span style={{ color: "var(--sat-syntax-keyword)" }}>const</span> vault ={" "}
                    <span style={{ color: "var(--sat-syntax-keyword)" }}>await</span> openVault(
                    <span style={{ color: "var(--sat-syntax-string)" }}>"~/Notes"</span>);
                  </div>
                  <div style={{ color: "var(--sat-syntax-comment)" }}>
                    // Native Rust search — sub-150ms recall on 25k notes
                  </div>
                </div>
              </div>
            </div>

            <div
              style={{
                height: STATUS,
                display: "flex",
                alignItems: "center",
                gap: 14,
                padding: "0 12px",
                background: "var(--sat-surface-2)",
                borderTop: "1px solid var(--sat-layout-divider)",
                color: "var(--sat-text-muted)",
                ...ROLE.label,
              }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    background: "var(--sat-state-success)",
                  }}
                />
                Ready
              </span>
              <span>358 words</span>
              <span>2,517 characters</span>
              <div style={{ flex: 1 }} />
              <span>Ln 14, Col 2</span>
              <span>UTF-8</span>
            </div>
          </div>
        </div>
      </button>
    );
  },
);

ThemePreviewCard.displayName = "ThemePreviewCard";
