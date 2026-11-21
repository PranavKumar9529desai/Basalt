import type { AgentToolSpec } from "../catalog";

/** Canvas scene probe kept beside the catalog so its schema table stays readable. */
export const CANVAS_TOOL_SPECS: readonly AgentToolSpec[] = [
  {
    name: "canvas_state",
    description:
      "Read the active canvas scene. Returns {open, nodeCount, files:[{id, path, fileType}]} with a bounded sample of file nodes. Returns open:false when no canvas leaf is active. Use it after a picker confirm to check what landed.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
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
