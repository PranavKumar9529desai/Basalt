import type { AgentToolSpec } from "../catalog";

/** Editor driving, DOM integrity audit, and perf-gate specs. */
export const EDITOR_TOOL_SPECS: readonly AgentToolSpec[] = [
  {
    name: "editor_type",
    description:
      "Insert or replace text in the active or named markdown editor using real CM6 input transactions. Returns {charsInserted, steps, cursor, elapsedMs}. Do not use it for navigation keys; use editor_move.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        text: { type: "string" },
        mode: {
          type: "string",
          enum: ["type", "paste", "replace-line"],
        },
        perFrame: { type: "boolean" },
        replaceRange: {
          type: "object",
          properties: {
            from: { type: "number" },
            to: { type: "number" },
          },
          required: ["from", "to"],
          additionalProperties: false,
        },
      },
      required: ["text"],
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
    name: "editor_scroll",
    description:
      "Scroll the active or named editor to top, middle, bottom, a 1-based line, or by pixel delta across N frames. Returns before/after scroll geometry and visible lines. Do not use it to move the caret; use editor_select.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        target: {
          type: "string",
          enum: ["top", "middle", "bottom", "line", "delta"],
        },
        line: { type: "number" },
        deltaPx: { type: "number" },
        steps: { type: "number", minimum: 1, maximum: 60 },
      },
      required: ["target"],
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
    name: "editor_dom_audit",
    description:
      "Audit the live CodeMirror DOM for line height drift, widget DOM leaks, focus traps, scroll overflow, and preview overlaps. Returns {ok} plus bounded issue lists. Do not use it for rebuild counts; use lens_state.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        maxDrifted: { type: "number", minimum: 1, maximum: 50 },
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
    name: "editor_perf_gate",
    description:
      "Run one editor perf scenario (typing-burst, fast-scroll, tab-switch, fold-toggle) and collect frames, Chromium metrics, Lens, and DOM audit. Returns a pass/fail scorecard. Do not use it for non-editor surfaces; use frame_probe.",
    inputSchema: {
      type: "object",
      properties: {
        scenario: {
          type: "string",
          enum: ["typing-burst", "fast-scroll", "tab-switch", "fold-toggle"],
        },
        path: { type: "string" },
        budgetMs: { type: "number", minimum: 1 },
        chars: { type: "number", minimum: 4, maximum: 120 },
        steps: { type: "number", minimum: 4, maximum: 60 },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      consequentialHint: true,
      untrustedContentHint: false,
      debugging: true,
    },
    runtime: "cdp",
    mutating: true,
  },
];
