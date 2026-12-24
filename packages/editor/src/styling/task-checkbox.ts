import { EditorView } from "@codemirror/view";
import {
  TASK_SIGNIFIER_SCHEMA,
  type TaskStatusRow,
} from "../input/task-signifier-schema";

type StyleRule = Parameters<typeof EditorView.baseTheme>[0][string];

interface StatusVisual {
  base?: StyleRule;
  after?: StyleRule;
}

/**
 * Shared task-checkbox styling — the box and its per-status glyphs are drawn
 * in pure CSS (no image assets), driven by the `data-status` attribute that
 * the schema emits:
 *
 * - inline editor widget (`input/task-list.ts`): a `.cm-task-checkbox` box
 *   wrapping an invisible `<input class="cm-task-checkbox-input">` that
 *   carries the click + a11y semantics;
 * - DQL ```tasks query rows (`block-widgets/task-query-html.ts`): a bare
 *   `.cm-task-checkbox` box span.
 *
 * Selectors are generated from schema rows, so a status cannot be painted in
 * one surface and left unstyled in another. Colors are `--sat-*` tokens only
 * (ADR-001).
 */
const STATUS_VISUALS: Record<string, (row: TaskStatusRow) => StatusVisual> = {
  // in_progress: half-filled with the warning color
  in_progress: () => ({
    base: {
      borderColor: "var(--sat-state-warning)",
      backgroundImage:
        "linear-gradient(90deg, var(--sat-state-warning) 50%, transparent 50%)",
    },
  }),
  // on_hold: the schema's checkbox glyph
  on_hold: (row) => ({
    after: {
      content: JSON.stringify(`"${row.chars[0]}"`),
      position: "absolute",
      inset: "0",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      fontSize: "var(--sat-type-label)",
      letterSpacing: "var(--sat-type-label-tracking)",
      fontWeight: "700",
      color: "var(--sat-state-warning)",
      pointerEvents: "none",
    },
  }),
  // done: success fill + white checkmark
  done: () => ({
    base: {
      backgroundColor: "var(--sat-state-success)",
      borderColor: "var(--sat-state-success)",
    },
    after: {
      content: '""',
      position: "absolute",
      top: "50%",
      left: "50%",
      width: "5px",
      height: "8px",
      border: "solid var(--sat-text-inverse)",
      borderWidth: "0 2px 2px 0",
      transform: "translate(-50%, -58%) rotate(45deg)",
      pointerEvents: "none",
    },
  }),
  // cancelled: muted border + horizontal dash
  cancelled: () => ({
    base: {
      borderColor: "var(--sat-text-muted)",
      opacity: "0.8",
    },
    after: {
      content: '""',
      position: "absolute",
      left: "3px",
      right: "3px",
      top: "50%",
      height: "2px",
      transform: "translateY(-50%)",
      borderRadius: "1px",
      backgroundColor: "var(--sat-text-muted)",
      pointerEvents: "none",
    },
  }),
};

const statusStyles = Object.fromEntries(
  TASK_SIGNIFIER_SCHEMA.statuses.flatMap((row): [string, StyleRule][] => {
    const visual = STATUS_VISUALS[row.name]?.(row);
    if (!visual) return [];
    const selector = `.cm-task-checkbox[data-status="${row.style}"]`;
    const rules: [string, StyleRule][] = [];
    if (visual.base) rules.push([selector, visual.base]);
    if (visual.after) rules.push([`${selector}::after`, visual.after]);
    return rules;
  }),
);

export const TASK_CHECKBOX_STYLE: Parameters<typeof EditorView.baseTheme>[0] = {
  // --- Box ---------------------------------------------------------------
  ".cm-task-checkbox": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    boxSizing: "border-box",
    flexShrink: "0",
    width: "16px",
    height: "16px",
    border: "1.5px solid var(--sat-layout-border)",
    borderRadius: "var(--sat-radius-sm, 4px)",
    backgroundColor: "transparent",
    position: "relative",
    transition:
      "border-color 120ms ease, background-color 120ms ease, box-shadow 120ms ease",
  },
  ".cm-task-checkbox:hover": {
    borderColor: "var(--sat-editor-task-accent, var(--sat-accent-primary))",
  },
  ".cm-task-checkbox:focus-within": {
    outline: "none",
    borderColor: "var(--sat-control-focus-ring, var(--sat-accent-primary))",
    boxShadow:
      "0 0 0 3px color-mix(in oklch, var(--sat-control-focus-ring, var(--sat-accent-primary)) 22%, transparent)",
  },
  // Invisible, input-covering hit + a11y surface (editor widget only).
  ".cm-task-checkbox-input": {
    appearance: "none",
    WebkitAppearance: "none",
    position: "absolute",
    inset: "0",
    margin: "0",
    padding: "0",
    border: "none",
    cursor: "pointer",
  },
  ...statusStyles,
};
