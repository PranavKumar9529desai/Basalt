import type { AgentToolSpec } from "../catalog";

/** Graph probes kept beside the catalog so its schema table stays readable. */
export const GRAPH_TOOL_SPECS: readonly AgentToolSpec[] = [
  {
    name: "graph_open",
    description:
      "Open or activate the Graph leaf through the tab store. Returns {tabId, viewType}. Do not use it to inspect engine state; graph_state does that.",
    inputSchema: {
      type: "object",
      properties: {},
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
    name: "graph_state",
    description:
      "Read the mounted graph: node count, alpha, camera, render stats. `sample` returns N active nodes; `revealed` limits it to timelapse nodes; `paths` tracks exact nodes, including hidden ones. Returns {open:false} when no graph is mounted.",
    inputSchema: {
      type: "object",
      properties: {
        sample: { type: "integer", minimum: 0, maximum: 2000 },
        paths: { type: "array", items: { type: "string" }, maxItems: 2000 },
        revealed: { type: "boolean" },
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
  {
    name: "graph_refit",
    description:
      "Fit the mounted graph camera to the current node bounds after a data rebuild. Returns {refit:true}. Do not use it before graph_open.",
    inputSchema: {
      type: "object",
      properties: {},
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
