import type { AgentToolSpec } from "../catalog";

/** Bases probes kept beside the catalog so its schema table stays readable. */
export const BASES_TOOL_SPECS: readonly AgentToolSpec[] = [
  {
    name: "bases_create",
    description:
      "Execute the registered bases:create command exactly as the command palette does, creating and opening a new .base file in the active vault. Returns {executed}. Do not use it to write into an arbitrary .base path; bases_patch does that.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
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
    name: "bases_state",
    description:
      "Run one page of a .base query through the Rust engine. Returns columns, allProperties, rows, groups, summaries and honest counts. Do not use it to inspect the mounted leaf or toolbar DOM; read the result payload instead.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Vault-relative .base path." },
        view: { type: "string", description: "View name; first view when omitted." },
        page: { type: "number", description: "Zero-based page (default 0)." },
        pageSize: { type: "number", description: "Rows per page, capped at 500." },
        search: { type: "string", description: "Whole-result in-base search." },
      },
      required: ["path"],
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
    name: "bases_patch",
    description:
      "Apply one toolbar-style patch to a .base view (sort, groupBy, order, limit, filters) through the Rust config writer. Returns the save result. Do not use it to edit note content; it only rewrites .base config.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Vault-relative .base path." },
        patch: { type: "object", description: "BaseConfigPatch fields; null clears a setting." },
      },
      required: ["path", "patch"],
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
