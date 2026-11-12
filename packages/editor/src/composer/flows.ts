import type { EditorState } from "@codemirror/state";
import {
  caretOutsideCheckbox,
  isInsideCodeBlock,
} from "../input/task-fresh";
import {
  DUE_EMOJI,
  parseTaskSignifiers,
  RECURRENCE_EMOJI,
  type TaskSignifiers,
} from "../input/task-signifiers";
import { priorityToEmoji } from "../lib/task-line";
import {
  HIGHLIGHT_COLOR_FLOW_ID,
  highlightColorFlow,
} from "./highlight-flow";
import type {
  ComposerOption,
  ComposerOptionIcon,
  ComposerPolicy,
  ComposerStep,
  ComposerStepSurface,
} from "./types";
import type { ComposerWriteSpec } from "./write";

/** Task metadata annotates an existing checkbox: every pick is written at
 *  once, so Escape leaves the earlier ones in place. */
export const TASK_METADATA_FLOW_ID = "task-metadata";
/** Quick capture generates a line: picks accumulate and are written together,
 *  one undo step, so Escape leaves the document untouched. */
export const TASK_INSERT_FLOW_ID = "task-insert";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const PRIORITIES: ReadonlyArray<{
  id: string;
  label: string;
  icon: ComposerOptionIcon;
}> = [
  { id: "highest", label: "Highest", icon: "chevrons-up" },
  { id: "high", label: "High", icon: "chevron-up" },
  { id: "medium", label: "Medium", icon: "minus" },
  { id: "low", label: "Low", icon: "chevron-down" },
  { id: "lowest", label: "Lowest", icon: "chevrons-down" },
];

const RECURRENCES: ReadonlyArray<{ id: string; label: string; rule?: string }> =
  [
    { id: "every-day", label: "Every day", rule: "every day" },
    { id: "every-week", label: "Every week", rule: "every week" },
    { id: "every-month", label: "Every month", rule: "every month" },
    { id: "every-year", label: "Every year", rule: "every year" },
    { id: "none", label: "Does not repeat" },
  ];

interface FlowStep {
  readonly id: string;
  readonly title: string;
  readonly surface: ComposerStepSurface;
  readonly satisfied: (signifiers: TaskSignifiers) => boolean;
  readonly options: () => readonly ComposerOption[];
}

const DUE_STEP: FlowStep = {
  id: "due",
  title: "Due date",
  surface: "calendar",
  satisfied: (signifiers) => Boolean(signifiers.due),
  // The calendar body is the host's; it resolves an ISO date, not a row.
  options: () => [],
};

const PRIORITY_STEP: FlowStep = {
  id: "priority",
  title: "Priority",
  surface: "list",
  satisfied: (signifiers) => signifiers.priority !== "none",
  options: () => {
    const priorities: ComposerOption[] = PRIORITIES.map((priority) => ({
      id: priority.id,
      label: priority.label,
      icon: priority.icon,
      insert: priorityToEmoji(priority.id) ?? "",
    }));
    priorities.push({
      id: "none",
      label: "No priority",
      icon: "minus",
      insert: "",
    });
    return priorities;
  },
};

const RECURRENCE_STEP: FlowStep = {
  id: "recurrence",
  title: "Repeat",
  surface: "list",
  satisfied: (signifiers) => Boolean(signifiers.recurrence),
  options: () =>
    RECURRENCES.map((recurrence) => ({
      id: recurrence.id,
      label: recurrence.label,
      insert: recurrence.rule ? `${RECURRENCE_EMOJI}${recurrence.rule}` : "",
    })),
};

/** The cascade order is the canonical task-line order (priority, due,
 *  recurrence) read from the top: a line needs its date before its priority.
 *  "Flat" means each step is re-derived from the line, never nested state. */
const TASK_STEPS: readonly FlowStep[] = [
  DUE_STEP,
  PRIORITY_STEP,
  RECURRENCE_STEP,
];

export interface ComposerDerivation {
  readonly step: ComposerStep;
  /** 1-based position of this step in the flow. */
  readonly index: number;
}

export interface ComposerFlow {
  readonly id: string;
  readonly policy: ComposerPolicy;
  /** Anchor and write point follow the caret, not the line end (highlight
   *  colors apply at the caret inside a line; task metadata appends at the
   *  line end). */
  readonly caretAnchored?: boolean;
  /** A single pick ends the flow. One color, one interaction: the palette
   *  must not come back after Enter. */
  readonly closeOnPick?: boolean;
  /** Whether the flow may start — or continue — with the caret at `pos`.
   *  Continuation uses the live caret, so a flow that annotates a line can
   *  end when the caret leaves its target region. */
  canStart(state: EditorState, pos: number): boolean;
  /** The next unanswered step, or null when the flow is complete. `skipped`
   *  holds steps the document cannot answer for: declined steps and staged
   *  picks that are still only in the draft. Everything else is derived from
   *  the line, so an eager pick that is later undone is offered again. */
  derive(
    state: EditorState,
    pos: number,
    skipped: readonly string[],
  ): ComposerDerivation | null;
  /** Map a host value (an option id, or an ISO date for calendar steps) to a
   *  pick. Unknown values are rejected. */
  pick(stepId: string, value: string): ComposerOption | null;
  /** Transaction that applies `picks`: one pick for eager flows, the whole
   *  draft for staged ones. */
  write(
    state: EditorState,
    pos: number,
    picks: readonly ComposerOption[],
  ): ComposerWriteSpec | null;
}

function lineAt(state: EditorState, pos: number) {
  return state.doc.lineAt(Math.max(0, Math.min(pos, state.doc.length)));
}

function stepDerivation(index: number): ComposerDerivation {
  const step = TASK_STEPS[index]!;
  return {
    step: {
      id: step.id,
      title: step.title,
      surface: step.surface,
      options: step.options(),
    },
    index: index + 1,
  };
}

function deriveTaskStep(
  signifiers: TaskSignifiers,
  skipped: readonly string[],
): ComposerDerivation | null {
  for (let index = 0; index < TASK_STEPS.length; index++) {
    const step = TASK_STEPS[index]!;
    if (skipped.includes(step.id)) continue;
    if (step.satisfied(signifiers)) continue;
    return stepDerivation(index);
  }
  return null;
}

function pickTaskOption(stepId: string, value: string): ComposerOption | null {
  const step = TASK_STEPS.find((candidate) => candidate.id === stepId);
  if (!step) return null;
  if (step.surface === "calendar") {
    if (!ISO_DATE.test(value)) return null;
    return { id: value, label: value, insert: `${DUE_EMOJI}${value}` };
  }
  return step.options().find((option) => option.id === value) ?? null;
}

/** Append one pick's signifier at the line end. The separator is emitted only
 *  when the line does not already end in whitespace — two consecutive picks
 *  must not leave a double space. */
function metadataWrite(
  state: EditorState,
  pos: number,
  picks: readonly ComposerOption[],
): ComposerWriteSpec | null {
  const inserts = picks
    .map((option) => option.insert)
    .filter((insert) => insert.length > 0);
  if (inserts.length === 0) return null;
  const line = lineAt(state, pos);
  const separator = /\s$/.test(line.text) ? "" : " ";
  return {
    changes: [
      { from: line.to, to: line.to, insert: `${separator}${inserts.join(" ")}` },
    ],
    // The description being typed comes first: a caret earlier on the line
    // stays there; a caret at the append point follows the signifier.
    selection: "keep-caret",
    userEvent: "input.complete",
  };
}

/** Write the accumulated draft as one task line below the caret's line, and
 *  leave the caret inside the checkbox so the description can be typed. */
function taskInsertWrite(
  state: EditorState,
  pos: number,
  picks: readonly ComposerOption[],
): ComposerWriteSpec {
  const line = lineAt(state, pos);
  const body = picks
    .map((option) => option.insert)
    .filter((insert) => insert.length > 0)
    .join(" ");
  const prefix = line.text.trim().length > 0 ? "\n- [ ] " : "- [ ] ";
  return {
    changes: [{ from: line.to, to: line.to, insert: `${prefix}${body}` }],
    selection: { anchor: line.to + prefix.length },
    userEvent: "input.complete",
  };
}

const FLOWS: Readonly<Record<string, ComposerFlow>> = {
  [TASK_METADATA_FLOW_ID]: {
    id: TASK_METADATA_FLOW_ID,
    policy: "eager",
    // `pos` is the caret: the cascade both starts and stays open only from
    // the description position, never from inside the checkbox.
    canStart(state, pos) {
      const line = lineAt(state, pos);
      if (isInsideCodeBlock(state, line.from)) return false;
      const signifiers = parseTaskSignifiers(line.text);
      if (!signifiers || !caretOutsideCheckbox(state, pos)) return false;
      // Finished work is not annotated through the composer: typing while
      // editing a done/cancelled task's text must not pop the cascade.
      return signifiers.status !== "done" && signifiers.status !== "cancelled";
    },
    derive(state, pos, skipped) {
      const signifiers = parseTaskSignifiers(lineAt(state, pos).text);
      if (!signifiers) return null;
      return deriveTaskStep(signifiers, skipped);
    },
    pick: pickTaskOption,
    write: metadataWrite,
  },
  [HIGHLIGHT_COLOR_FLOW_ID]: highlightColorFlow,
  [TASK_INSERT_FLOW_ID]: {
    id: TASK_INSERT_FLOW_ID,
    policy: "staged",
    canStart(state, pos) {
      return !isInsideCodeBlock(state, lineAt(state, pos).from);
    },
    derive(_state, _pos, skipped) {
      for (let index = 0; index < TASK_STEPS.length; index++) {
        // A generated line has no existing signifiers to satisfy a step.
        if (skipped.includes(TASK_STEPS[index]!.id)) continue;
        return stepDerivation(index);
      }
      return null;
    },
    pick: pickTaskOption,
    write: taskInsertWrite,
  },
};

export function composerFlow(id: string): ComposerFlow | null {
  return FLOWS[id] ?? null;
}
