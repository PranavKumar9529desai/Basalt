import type { AgentToolSpec } from "../catalog";
import { AUDIT_SURFACES } from "../tools/layoutAudit";

/** Programmatic layout verification probes. */
export const LAYOUT_TOOL_SPECS: readonly AgentToolSpec[] = [
  {
    name: "layout_audit",
    description:
      "Audit a mounted UI surface for horizontal overflow, bleed, zero-size controls, overlapping rows, wrap counts, animations and drag geometry. Returns {ok, counts}, issues and motion boxes. Use workspace_chrome for static geometry.",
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
  {
    name: "preview_audit",
    description:
      "Audit mounted document previews for SVG collapse, viewBox clipping, horizontal overflow, off-center media, and broken images. Returns {ok, inspected, counts, issues}. Do not use for UI chrome; use layout_audit.",
    inputSchema: {
      type: "object",
      properties: {
        scope: {
          type: "string",
          enum: ["cards", "search", "all"],
        },
        path: { type: "string" },
        allowEmpty: { type: "boolean" },
        maxIssues: { type: "number", minimum: 1, maximum: 200 },
      },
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
