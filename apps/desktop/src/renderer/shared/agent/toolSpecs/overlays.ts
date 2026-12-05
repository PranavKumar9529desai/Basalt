import type { AgentToolSpec } from "../catalog";

/** Overlay probes (Quick Switcher and Command Palette) kept beside the catalog. */
export const OVERLAY_TOOL_SPECS: readonly AgentToolSpec[] = [
  {
    name: "quick_switcher",
    description:
      "Open or close the Quick Switcher overlay, optionally setting the filter query when opening. Returns {open, query}. Do not use it to search notes programmatically; search does that.",
    inputSchema: {
      type: "object",
      properties: {
        open: { type: "boolean" },
        query: { type: "string" },
      },
      required: ["open"],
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
    name: "command_palette",
    description:
      "Open or close the Command Palette overlay. Returns {open}. Do not use it to search command ids; palette_search does that.",
    inputSchema: {
      type: "object",
      properties: {
        open: { type: "boolean" },
      },
      required: ["open"],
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
];
