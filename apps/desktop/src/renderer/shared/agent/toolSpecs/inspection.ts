import type { AgentToolSpec } from "../catalog";

/** Workspace layout, theme/settings, render evidence and overlay specs. */
export const INSPECTION_TOOL_SPECS: readonly AgentToolSpec[] = [
  {
    name: "workspace_layout",
    description:
      "Adjust docks, main panes, split ratio, source modes and opened notes through the Workspace tree. Accepts docks, panes, paths, splitRatio, leftSourceMode and rightMode. Returns pane geometry and dock state; use workspace_chrome to read only.",
    inputSchema: {
      type: "object",
      properties: {
        docks: {
          type: "object",
          properties: {
            left: { type: "boolean" },
            right: { type: "boolean" },
          },
          additionalProperties: false,
        },
        panes: { type: "string", enum: ["single", "split"] },
        paths: {
          type: "array",
          items: { type: "string" },
          description: "Vault-relative note paths to open in the target panes.",
        },
        splitRatio: {
          type: "number",
          description: "Left pane share: ratio in (0,1] or percent in (1,100].",
        },
        leftSourceMode: {
          type: "boolean",
          description: "true enables raw source mode in the left pane.",
        },
        rightMode: {
          type: "string",
          enum: ["live", "source"],
          description: "Edit surface for the right pane: live preview or source.",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      consequentialHint: true,
      untrustedContentHint: false,
      debugging: true,
    },
    runtime: "renderer",
    mutating: true,
  },
  {
    name: "theme_set",
    description:
      "Set the active theme by manifest id through host presentation settings. Applies and awaits data-theme and data-theme-mode attributes and returns the theme, mode and stored setting. Use settings_set for other keys.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "Theme id from the theme manifest, e.g. dark or light.",
        },
      },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      consequentialHint: true,
      untrustedContentHint: false,
      debugging: true,
    },
    runtime: "renderer",
    mutating: true,
  },
  {
    name: "settings_set",
    description:
      "Write one settings key through host presentation settings after schema validation. Returns the key, stored value, previous value and applied flag. Theme writes route through theme_set; unknown keys fail.",
    inputSchema: {
      type: "object",
      properties: {
        key: {
          type: "string",
          description: "Settings schema key, e.g. mermaidVaultTrust.",
        },
        value: {
          description: "Value matching the key's schema type.",
        },
      },
      required: ["key", "value"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      consequentialHint: true,
      untrustedContentHint: false,
      debugging: true,
    },
    runtime: "renderer",
    mutating: true,
  },
  {
    name: "editor_render_state",
    description:
      "Read editor render state: KaTeX blocks, Mermaid ready/pending, trust banner, images, Excalidraw canvas, embed SVGs, scroll metrics and visibility. Pass trustVault:true to trust the vault and await rebuild. Use preview_state for structure.",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Vault-relative note path (default: active note).",
        },
        trustVault: {
          type: "boolean",
          description:
            "Write mermaidVaultTrust true, clear caches and await the editor rebuild.",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      consequentialHint: true,
      untrustedContentHint: false,
      debugging: true,
    },
    runtime: "renderer",
    mutating: true,
  },
  {
    name: "overlay_state",
    description:
      "Read open dialogs, insert-menu highlight, table-picker active/selected cells, composer step and requestMeasure freshness. Returns dialog boxes, cell rects and composer options. Use ui_state for modal flags.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      consequentialHint: false,
      untrustedContentHint: false,
      debugging: true,
    },
    runtime: "renderer",
    mutating: false,
  },
];
