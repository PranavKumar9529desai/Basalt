import type { AgentToolSpec } from "../catalog";

/** File recovery probe kept beside the catalog so its schema table stays readable. */
export const RECOVERY_TOOL_SPECS: readonly AgentToolSpec[] = [
  {
    name: "recovery_state",
    description:
      "Open File recovery for a vault-relative path (or read the open one) and wait for its panes to settle. Returns per-pane status, rendered rows, selected file, and preview chars and first line. Not for note bytes; read_note serves those.",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description:
            "Vault-relative note to open recovery for; omit to read the dialog already open.",
        },
        timeoutMs: {
          type: "number",
          description: "How long to wait for a settled preview (default 8000).",
        },
        diagnostics: {
          type: "boolean",
          description:
            "Time flush, purge and list with a 3s cap each to find a hanging command.",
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
];
