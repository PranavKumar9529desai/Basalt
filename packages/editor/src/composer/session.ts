import {
  StateEffect,
  StateField,
  type EditorState,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { composerFlow, TASK_METADATA_FLOW_ID } from "./flows";
import type {
  ComposerAnchor,
  ComposerCloseReason,
  ComposerOption,
  ComposerPolicy,
  ComposerStep,
} from "./types";

/**
 * One open composer session. The anchor is a document position — `to` is the
 * write point and is re-derived from the live line on every transaction, so
 * nothing here goes stale when the user keeps typing (ADR-099 §2).
 */
export interface ComposerSession {
  readonly id: number;
  readonly flowId: string;
  readonly policy: ComposerPolicy;
  readonly anchor: ComposerAnchor;
  readonly step: ComposerStep;
  readonly index: number;
  /** Staged picks, in order. Eager flows keep this empty — the document is
   *  the record. */
  readonly draft: readonly ComposerOption[];
  /** Step ids derivation must not offer again although the document cannot
   *  show the answer: a declined step (empty insert), or a staged pick that
   *  is still only in the draft. An eager pick is NOT listed — undo removes
   *  it from the document, and the step must then be offered again. */
  readonly skipped: readonly string[];
  /** Generic prompt session (ADR-0141): the step is fixed data, not derived
   *  from a flow, and the continuation lives in the prompt resolver registry. */
  readonly prompt?: boolean;
}

/** Continuation for a generic prompt session (ADR-0141): a closure held for
 *  the session's lifetime, kept outside the serializable session state. */
export type PromptResolver = (value: string | null) => void;

const promptResolvers = new Map<number, PromptResolver>();

export function registerPromptResolver(
  sessionId: number,
  resolver: PromptResolver,
): void {
  promptResolvers.set(sessionId, resolver);
}

export function takePromptResolver(sessionId: number): PromptResolver | null {
  const resolver = promptResolvers.get(sessionId) ?? null;
  promptResolvers.delete(sessionId);
  return resolver;
}

export function dropPromptResolver(sessionId: number): void {
  promptResolvers.delete(sessionId);
}

export interface ComposerState {
  readonly session: ComposerSession | null;
  /** The last close, held so the host hears about each one exactly once even
   *  though a transaction is the only place a session can end. */
  readonly closed: { readonly id: number; readonly reason: ComposerCloseReason } | null;
}

const INITIAL: ComposerState = { session: null, closed: null };

export const startComposerSessionEffect = StateEffect.define<{
  id: number;
  flowId: string;
  at: number;
}>();
export const composerAnswerEffect = StateEffect.define<{
  stepId: string;
  option: ComposerOption;
}>();
export const closeComposerSessionEffect = StateEffect.define<ComposerCloseReason>();
export const startPromptSessionEffect = StateEffect.define<{
  id: number;
  step: ComposerStep;
  from: number;
  to: number;
  assoc: -1 | 1;
}>();

function startSession(
  state: EditorState,
  spec: { id: number; flowId: string; at: number },
): ComposerSession | null {
  const flow = composerFlow(spec.flowId);
  if (!flow) return null;
  const caret = Math.max(0, Math.min(spec.at, state.doc.length));
  const line = state.doc.lineAt(caret);
  if (!flow.canStart(state, caret)) return null;
  const pos = flow.caretAnchored ? caret : line.to;
  const derivation = flow.derive(state, pos, []);
  if (!derivation) return null;
  return {
    id: spec.id,
    flowId: flow.id,
    policy: flow.policy,
    anchor: { from: line.from, to: pos, assoc: -1 },
    step: derivation.step,
    index: derivation.index,
    draft: [],
    skipped: [],
  };
}

export const composerSessionField = StateField.define<ComposerState>({
  create: () => INITIAL,
  update(value, tr) {
    let session = value.session;
    let closed = value.closed;

    // Stored offsets are pre-transaction; map them before anything reads text.
    if (session && tr.docChanged) {
      session = {
        ...session,
        anchor: {
          ...session.anchor,
          from: tr.changes.mapPos(session.anchor.from, session.anchor.assoc),
          ...(session.prompt
            ? { to: tr.changes.mapPos(session.anchor.to, 1) }
            : {}),
        },
      };
    }

    for (const effect of tr.effects) {
      if (effect.is(startPromptSessionEffect)) {
        if (session) continue;
        const { step, from, to, assoc } = effect.value;
        const caret = Math.max(0, Math.min(from, tr.state.doc.length));
        session = {
          id: effect.value.id,
          flowId: "prompt",
          policy: "eager",
          anchor: {
            from: caret,
            to: Math.max(caret, Math.min(to, tr.state.doc.length)),
            assoc,
          },
          step,
          index: 1,
          draft: [],
          skipped: [],
          prompt: true,
        };
      } else if (effect.is(startComposerSessionEffect)) {
        if (session) continue;
        session = startSession(tr.state, effect.value);
        if (!session) {
          closed = { id: effect.value.id, reason: "invalid" };
        }
      } else if (effect.is(composerAnswerEffect)) {
        if (!session) continue;
        const { stepId, option } = effect.value;
        const settled =
          session.policy === "staged" || option.insert.length === 0;
        session = {
          ...session,
          draft:
            session.policy === "staged"
              ? [...session.draft, option]
              : session.draft,
          skipped:
            settled && !session.skipped.includes(stepId)
              ? [...session.skipped, stepId]
              : session.skipped,
        };
      } else if (effect.is(closeComposerSessionEffect)) {
        if (!session) continue;
        closed = { id: session.id, reason: effect.value };
        session = null;
      }
    }

    if (!session) return { session: null, closed };

    // A prompt session keeps its fixed step; it only ends when the caret
    // leaves the anchor line (the overlay's Esc goes through the plugin,
    // which notifies the resolver before closing).
    if (session.prompt) {
      const promptLine = tr.state.doc.lineAt(session.anchor.from);
      if (
        tr.selection &&
        tr.state.doc.lineAt(tr.state.selection.main.head).number !==
          promptLine.number
      ) {
        return {
          session: null,
          closed: { id: session.id, reason: "invalid" },
        };
      }
      return { session, closed };
    }

    const line = tr.state.doc.lineAt(session.anchor.from);
    // The caret leaving the anchor line ends the composer; so does the line
    // stopping being a valid target (checkbox removed, wrapped in a fence).
    if (
      tr.selection &&
      tr.state.doc.lineAt(tr.state.selection.main.head).number !== line.number
    ) {
      return { session: null, closed: { id: session.id, reason: "invalid" } };
    }
    const flow = composerFlow(session.flowId);
    const caret = tr.state.selection.main.head;
    if (!flow || !flow.canStart(tr.state, caret)) {
      return { session: null, closed: { id: session.id, reason: "invalid" } };
    }
    const pos = flow.caretAnchored ? caret : line.to;
    const derivation = flow.derive(tr.state, pos, session.skipped);
    if (!derivation) {
      return { session: null, closed: { id: session.id, reason: "resolved" } };
    }
    return {
      session: {
        ...session,
        anchor: { from: line.from, to: pos, assoc: -1 },
        step: derivation.step,
        index: derivation.index,
      },
      closed,
    };
  },
});

/** The one composer slot app-wide (ADR-099 §5). Held outside editor state
 *  because it spans editors; the plugin clears it when its session ends. */
let activeComposer: { view: EditorView; id: number } | null = null;
let nextSessionId = 1;

/** Clear the single slot when it still belongs to this view (and session).
 *  The plugin calls this when a session ends; `destroy` passes no id. */
export function releaseComposerSlot(view: EditorView, id?: number): void {
  if (activeComposer?.view !== view) return;
  if (id !== undefined && activeComposer.id !== id) return;
  activeComposer = null;
}

/**
 * Open a composer at the caret in `view`. Returns false when the flow cannot
 * start there, or when the single slot holds a staged draft — silently
 * discarding typed picks is the only unrecoverable failure.
 */
export function openComposerSession(
  view: EditorView,
  flowId: string = TASK_METADATA_FLOW_ID,
): boolean {
  if (!view.state.field(composerSessionField, false)) return false;
  const flow = composerFlow(flowId);
  if (!flow) return false;
  const at = view.state.selection.main.head;
  if (!flow.canStart(view.state, at)) return false;

  if (activeComposer) {
    const live =
      activeComposer.view.state.field(composerSessionField, false)?.session ??
      null;
    if (live) {
      if (live.policy === "staged" && live.draft.length > 0) return false;
      activeComposer.view.dispatch({
        effects: closeComposerSessionEffect.of("replaced"),
      });
    }
  }

  view.dispatch({
    effects: startComposerSessionEffect.of({
      id: nextSessionId++,
      flowId,
      at,
    }),
  });
  const session = view.state.field(composerSessionField, false)?.session ?? null;
  if (!session) return false;
  activeComposer = { view, id: session.id };
  return true;
}

/**
 * Open a generic prompt step (ADR-0141) anchored at document positions, with
 * its continuation held in the prompt resolver registry. Same single-slot
 * rule as flows: a staged draft is never silently discarded.
 */
export function openPromptSession(
  view: EditorView,
  spec: {
    step: ComposerStep;
    from: number;
    to: number;
    assoc?: -1 | 1;
  },
  resolve: PromptResolver,
): boolean {
  if (!view.state.field(composerSessionField, false)) return false;
  if (activeComposer) {
    const live =
      activeComposer.view.state.field(composerSessionField, false)?.session ??
      null;
    if (live) {
      if (live.policy === "staged" && live.draft.length > 0) return false;
      dropPromptResolver(live.id);
      activeComposer.view.dispatch({
        effects: closeComposerSessionEffect.of("replaced"),
      });
    }
  }
  const id = nextSessionId++;
  registerPromptResolver(id, resolve);
  view.dispatch({
    effects: startPromptSessionEffect.of({
      id,
      step: spec.step,
      from: spec.from,
      to: spec.to,
      assoc: spec.assoc ?? 1,
    }),
  });
  const session = view.state.field(composerSessionField, false)?.session ?? null;
  if (!session || session.id !== id) {
    dropPromptResolver(id);
    return false;
  }
  activeComposer = { view, id };
  return true;
}

