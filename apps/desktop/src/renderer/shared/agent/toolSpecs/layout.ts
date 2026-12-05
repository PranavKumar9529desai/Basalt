import type { AgentToolSpec } from "../catalog";
import { AUDIT_SURFACES } from "../tools/layoutAudit";

/** Programmatic layout verification probes. */
export const LAYOUT_TOOL_SPECS: readonly AgentToolSpec[] = [
  {
    name: "layout_audit",
    description:
      "Audit a mounted UI surface for horizontal scrollbars, bleed, zero-size controls, overlapping rows, and wrap counts. Returns {ok, counts} plus bounded issue lists. Do not use it for header slot order; use workspace_chrome.",
    inputSchema: {
      type: "object",
      properties: {
        surface: {
          type: "string",
          enum: [...AUDIT_SURFACES],
        },
        maxIssues: { type: "number", minimum: 1, maximum: 100 },
      },
      required: ["surface"],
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
