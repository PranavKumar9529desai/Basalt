import type { AgentToolSpec } from "../catalog";

export const TAB_MOTION_TOOL_SPECS: readonly AgentToolSpec[] = [
  {
    name: "tab_reflow_probe",
    description:
      "Sample pane tab pill rectangles per frame around one close, open or reorder. Returns survivor displacement, settle times, overlay lifetime and frame count. Use it to prove tab motion; use workspace_chrome for static geometry.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", description: "close | open | reorder (default close)." },
        path: { type: "string", description: "Vault-relative path for close and open." },
        tabId: { type: "string", description: "Exact tab id to close, instead of a path." },
        paneId: { type: "string", description: "Pane to measure in a split workspace (default first)." },
        ms: { type: "number", description: "Sampling budget in ms (default 320)." },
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
