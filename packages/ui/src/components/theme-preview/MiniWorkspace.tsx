import {
  IconChevronLeft,
  IconChevronRight,
  IconDots,
  IconFilePlus,
  IconFolderPlus,
  IconLayoutSidebarLeftCollapse,
  IconPlus,
  IconSortAscending,
  IconX,
} from "@tabler/icons-react";
import type { FC } from "react";
import { FileIcon, FolderIcon } from "../file-tree/icons";
import "../tabs/tab-chrome.css";
import { MINI_GEOMETRY } from "./mini-geometry";

/**
 * Static replicas of the three regions that would drag the feature graph into a
 * modal: the file tree (virtualizer + vault store), the editor (a CodeMirror
 * instance), and the status bar (two store subscriptions).
 *
 * The frame and the ribbon around them are the real components — see
 * `ThemePreviewCard`. Static role pairs, not template-built names, so
 * `check-tokens` can see the references.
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
  { kind: "folder", label: "Daily", open: true },
  { kind: "folder", label: "Architecture", open: false },
  { kind: "folder", label: "Research", open: true },
  { kind: "note", label: "Basalt Workspace", depth: 1, selected: true },
  { kind: "note", label: "Tantivy Search Index", depth: 1 },
  { kind: "note", label: "WASM Component Host", depth: 1 },
  { kind: "note", label: "Theme Tokens", depth: 1 },
  { kind: "folder", label: "Templates", open: false },
] as const;

export const MiniDock: FC = () => {
  return (
    <div
      style={{
        width: MINI_GEOMETRY.dock,
        height: "100%",
        background: "var(--sat-surface-2)",
        borderRight: "1px solid var(--sat-layout-divider)",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          height: MINI_GEOMETRY.band,
          display: "flex",
          alignItems: "center",
          gap: 2,
          padding: "0 8px",
          borderBottom: "1px solid var(--sat-layout-divider)",
        }}
      >
        {[
          IconFilePlus,
          IconFolderPlus,
          IconSortAscending,
          IconLayoutSidebarLeftCollapse,
        ].map((Glyph, index) => (
          <div
            key={index}
            style={{
              width: 26,
              height: 24,
              display: "grid",
              placeItems: "center",
              borderRadius: 5,
              background: index === 0 ? "var(--sat-surface-3)" : "transparent",
              color:
                index === 0
                  ? "var(--sat-text-primary)"
                  : "var(--sat-text-muted)",
            }}
          >
            <Glyph size={14} />
          </div>
        ))}
      </div>

      <div
        style={{
          padding: "6px 6px 0",
          display: "flex",
          flexDirection: "column",
          gap: 1,
        }}
      >
        {TREE.map((node) => {
          const selected = "selected" in node;
          const isFolder = node.kind === "folder";
          return (
            <div
              key={node.label}
              style={{
                height: MINI_GEOMETRY.row,
                display: "flex",
                alignItems: "center",
                gap: 6,
                paddingLeft: 6 + ("depth" in node ? node.depth * 16 : 0),
                paddingRight: 6,
                borderRadius: 5,
                background: selected
                  ? "color-mix(in srgb, var(--sat-accent-primary) 14%, var(--sat-surface-2))"
                  : "transparent",
                color: selected
                  ? "var(--sat-text-primary)"
                  : isFolder
                    ? "var(--sat-text-secondary)"
                    : "var(--sat-text-muted)",
                fontWeight: selected ? 600 : 400,
                ...ROLE.body,
              }}
            >
              {isFolder ? (
                <IconChevronRight
                  size={11}
                  style={{
                    flexShrink: 0,
                    transform: node.open ? "rotate(90deg)" : undefined,
                  }}
                />
              ) : (
                <span style={{ width: 11, flexShrink: 0 }} />
              )}
              {isFolder ? <FolderIcon /> : <FileIcon />}
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {node.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/** Tab strip + leaf header + prose. The editor itself is never mounted here. */
export const MiniPanes: FC = () => {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
        background: "var(--sat-editor-background)",
      }}
    >
      <div
        style={{
          height: MINI_GEOMETRY.band,
          display: "flex",
          alignItems: "flex-end",
          gap: 2,
          paddingLeft: 8,
          background: "var(--sat-surface-2)",
          borderBottom: "1px solid var(--sat-layout-divider)",
        }}
      >
        <div
          className="sat-tab-active"
          style={{
            height: MINI_GEOMETRY.tab,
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
            height: MINI_GEOMETRY.tab,
            display: "flex",
            alignItems: "center",
            gap: 7,
            padding: "0 10px",
            color: "var(--sat-text-muted)",
            ...ROLE.compact,
          }}
        >
          <span>Architecture Drawing</span>
        </div>
        <div
          style={{
            display: "grid",
            placeItems: "center",
            width: 22,
            height: MINI_GEOMETRY.tab,
            color: "var(--sat-text-muted)",
          }}
        >
          <IconPlus size={13} />
        </div>
      </div>

      <div
        style={{
          position: "relative",
          height: MINI_GEOMETRY.leafHeader,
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
        <span
          style={{
            position: "absolute",
            left: "50%",
            transform: "translateX(-50%)",
            color: "var(--sat-text-secondary)",
          }}
        >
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
        <div
          style={{
            maxWidth: "var(--sat-editor-readable-width)",
            margin: "0 auto",
          }}
        >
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
            Obsidian-class desktop Markdown workspace powered by Electron and a
            Rust core, engineered for sub-16ms input latency.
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
          <ul
            style={{
              margin: "0 0 14px",
              paddingLeft: 2,
              listStyle: "none",
              color: "var(--sat-text-primary)",
            }}
          >
            {[
              ["Single-Renderer", " CodeMirror 6 unified live preview"],
              ["Tantivy", " native full-text and Nucleo fuzzy search"],
              ["WASM", " force simulation for the link graph"],
            ].map(([name, rest]) => (
              <li
                key={name}
                style={{ marginBottom: 4, paddingLeft: 16, textIndent: -16 }}
              >
                <span
                  style={{
                    color: "var(--sat-list-bullet-color)",
                    display: "inline-block",
                    width: 16,
                  }}
                >
                  •
                </span>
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
              <span style={{ color: "var(--sat-syntax-keyword)" }}>const</span>{" "}
              vault ={" "}
              <span style={{ color: "var(--sat-syntax-keyword)" }}>await</span>{" "}
              openVault(
              <span style={{ color: "var(--sat-syntax-string)" }}>
                &quot;~/Notes&quot;
              </span>
              );
            </div>
            <div style={{ color: "var(--sat-syntax-comment)" }}>
              // Native Rust search — sub-150ms recall on 25k notes
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const MiniStatusBar: FC = () => {
  return (
    <div
      style={{
        height: MINI_GEOMETRY.status,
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
  );
};
