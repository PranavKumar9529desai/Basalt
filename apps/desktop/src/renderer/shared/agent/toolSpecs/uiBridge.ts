import type { AgentToolSpec } from "../catalog";

/** UI SDK bridge tools, kept beside the catalog so its schema table stays readable. */
export const UI_TOOL_SPECS: readonly AgentToolSpec[] = [
  {
    name: "ui_snapshot",
    description:
      "Read mounted UI SDK controls by accessible name: ref, kind, label, state, actions. Returns {items,total,truncated} capped at 50 rows. Use ui_query to narrow; truncated:true means you did not see all.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "number",
          description: "Max rows (default 50, cap 50).",
        },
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
    name: "ui_query",
    description:
      "Find UI SDK controls or one list's choices by text, within, kind, closed or from. Returns {items,total,truncated} capped at 50 rows, or an error for an unknown within. Use ui_snapshot for the whole page.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Label/row text, whole words." },
        within: {
          type: "string",
          description: "One list by ref or label; returns its choices.",
        },
        kind: {
          type: "string",
          description: "One component kind, e.g. select.",
        },
        closed: {
          type: "boolean",
          description: "Read behind closed tabs/sections.",
        },
        from: {
          type: "number",
          description: "Skip choices with within (pages of 50).",
        },
        limit: {
          type: "number",
          description: "Max rows (default 50, cap 50).",
        },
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
    name: "ui_act",
    description:
      "Run steps {ref,action,args} through UI SDK controls' own interfaces, by ref or label from ui_snapshot. Returns steps/values; a failed step is an error, never empty success. Confirm-marked steps need confirm:true.",
    inputSchema: {
      type: "object",
      properties: {
        steps: {
          type: "array",
          description: "Steps run in order; a failed step stops the call.",
          items: {
            type: "object",
            properties: {
              ref: {
                type: "string",
                description: "Component ref (c1…) or accessible label.",
              },
              action: {
                type: "string",
                description:
                  "Snapshot action, e.g. setValue, setChecked, press.",
              },
              args: {
                type: "array",
                items: {},
                description: "Action arguments (default []).",
              },
            },
            required: ["ref", "action"],
            additionalProperties: false,
          },
        },
        confirm: {
          type: "boolean",
          description: "Approve data-agent-confirm steps explicitly.",
        },
      },
      required: ["steps"],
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
