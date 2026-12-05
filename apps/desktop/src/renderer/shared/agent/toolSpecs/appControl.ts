import type { AgentToolSpec } from "../catalog";

/** Universal app control and deterministic fixture tools. */
export const APP_CONTROL_TOOL_SPECS: readonly AgentToolSpec[] = [
  {
    name: "command_execute",
    description:
      "Execute a registered command by id through the command service, with optional arguments. Returns {id, name, available, executed}. Do not use it to discover command ids; palette_search does that.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Command id from palette_search." },
        args: {
          type: "array",
          description: "Optional arguments forwarded to the command action.",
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
    name: "ui_state",
    description:
      "Read open overlays, modal flags, side dock open state and widths, and focused element metadata. Returns one compact UI state snapshot. Do not use it for tab structure or geometry; use app_state or workspace_chrome.",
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
  {
    name: "vault_fixture",
    description:
      "Seed, list, or clean up deterministic test notes under _agent_fixtures/ for UI and editor probes. Returns created or removed vault-relative paths. Do not use it to edit user notes; use note_open and editor tools.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["seed", "cleanup", "list"],
        },
        preset: {
          type: "string",
          enum: [
            "long-filename",
            "large-markdown",
            "heavy-widgets",
            "deep-nested-list",
            "custom",
          ],
        },
        name: { type: "string" },
        content: { type: "string" },
        lines: { type: "number" },
        open: { type: "boolean" },
      },
      required: ["action"],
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
