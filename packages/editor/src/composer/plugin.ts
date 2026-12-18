import type { Extension, StateEffect } from "@codemirror/state";
import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import {
  createEditorCapabilities,
  type EditorCapabilities,
} from "../capabilities";
import {
  caretOutsideCheckbox,
  taskLineAt,
} from "../input/task-fresh";
import { highlightColorTrigger } from "./highlight-trigger";
import { composerFlow } from "./flows";
import { applyWrite, type WriteSpec } from "../write";
import { dropPromptResolver, takePromptResolver } from "./prompt";
import {
  closeComposerSessionEffect,
  composerAnswerEffect,
  composerSessionField,
  openComposerSession,
  releaseComposerSlot,
  type ComposerSession,
} from "./session";
import type { ComposerHost } from "./types";

function report(error: unknown, callback: string): void {
  console.warn(`composer ${callback} failed`, error);
}

class ComposerPlugin {
  private published: {
    id: number;
    stepId: string;
    index: number;
    value: string | undefined;
  } | null = null;
  private lastClosedId = 0;
  private suppressLine: number | null = null;
  private lastTaskLine: number | null = null;
  private scheduled = false;
  private destroyed = false;
  private readonly capabilities: EditorCapabilities;

  constructor(
    private readonly view: EditorView,
    private readonly host: ComposerHost,
  ) {
    this.capabilities = createEditorCapabilities(view);
    this.sync();
  }

  update(update: ViewUpdate): void {
    // Close/publish first: the trigger must see the suppression a cancel just
    // recorded, or the same transaction that closes would schedule a reopen.
    this.sync();
    this.trigger(update);
  }

  destroy(): void {
    this.destroyed = true;
    if (this.published) {
      releaseComposerSlot(this.view);
      try {
        this.host.onComposerClose?.(this.published.id, "invalid");
      } catch (error) {
        report(error, "onComposerClose");
      }
    }
  }

  /** Typing in a task line's description opens the cascade once per line
   *  visit. Caret movement alone — a pointer selection, or the Enter that
   *  continued a list — must not consume the offer, or clicking into a task
   *  and typing would never open it. A dismissed line stays dismissed until
   *  the caret leaves it. */
  private trigger(update: ViewUpdate): void {
    // An open session owns the line: its offer is spent, and the writes it
    // dispatches must not schedule another open.
    if (update.state.field(composerSessionField, false)?.session) {
      return;
    }
    // Suppression belongs to the line it was dismissed on; leaving that line
    // re-arms the trigger, even when the caret lands on a non-task line.
    if (this.suppressLine !== null) {
      const caretLine = update.state.doc.lineAt(
        update.state.selection.main.head,
      ).number;
      if (caretLine !== this.suppressLine) this.suppressLine = null;
    }
    const taskLine = taskLineAt(update.state);
    if (taskLine === null) {
      this.lastTaskLine = null;
      return;
    }
    if (this.suppressLine !== null) {
      return;
    }
    // Only typing consumes (and opens) the per-line offer. `input.type`
    // covers the keystroke that completes the checkbox and the selection-only
    // skip over the auto-inserted `]`; paste/completion events are not typing
    // and must not open it.
    if (!update.transactions.some((tr) => tr.isUserEvent("input.type"))) {
      return;
    }
    if (this.lastTaskLine === taskLine) return;
    this.lastTaskLine = taskLine;
    this.scheduleOpen(taskLine);
  }

  /** CodeMirror forbids dispatch during an update; open on the next task. */
  private scheduleOpen(line: number): void {
    if (this.scheduled) return;
    this.scheduled = true;
    setTimeout(() => {
      this.scheduled = false;
      if (this.destroyed) return;
      if (this.suppressLine === line) return;
      const state = this.view.state;
      const caret = state.selection.main.head;
      // The description may have been typed in the meantime; that is fine.
      // Only a different line or a caret back inside the checkbox cancels it.
      if (state.doc.lineAt(caret).number !== line) return;
      if (!caretOutsideCheckbox(state, caret)) return;
      // The open can be refused (code block, finished task, a staged draft
      // holding the single slot). Re-arm so the next typed stroke retries.
      if (!openComposerSession(this.view) && this.lastTaskLine === line) {
        this.lastTaskLine = null;
      }
    }, 0);
  }

  private sync(): void {
    const value = this.view.state.field(composerSessionField, false);
    const session = value?.session ?? null;
    const closed = value?.closed ?? null;

    if (closed && closed.id !== this.lastClosedId) {
      this.lastClosedId = closed.id;
      dropPromptResolver(closed.id);
      releaseComposerSlot(this.view, closed.id);
      if (closed.reason === "cancel") {
        this.suppressLine = this.view.state.doc.lineAt(
          this.view.state.selection.main.head,
        ).number;
        this.lastTaskLine = this.suppressLine;
      }
      try {
        this.host.onComposerClose?.(closed.id, closed.reason);
      } catch (error) {
        report(error, "onComposerClose");
      }
    }

    if (!session) {
      this.published = null;
      return;
    }
    if (
      this.published &&
      this.published.id === session.id &&
      this.published.stepId === session.step.id &&
      this.published.index === session.index &&
      this.published.value === session.step.value
    ) {
      return;
    }
    this.published = {
      id: session.id,
      stepId: session.step.id,
      index: session.index,
      value: session.step.value,
    };
    try {
      this.host.onComposerStep?.(this.buildRequest(session), (value) =>
        this.pick(session.id, session.step.id, value),
      );
    } catch (error) {
      report(error, "onComposerStep");
    }
  }

  private buildRequest(session: ComposerSession) {
    const view = this.view;
    const id = session.id;
    return {
      sessionId: id,
      flowId: session.flowId,
      policy: session.policy,
      step: session.step,
      anchor: session.anchor,
      index: session.index,
      draft: session.draft
        .map((option) => option.label)
        .filter((label) => label.length > 0),
      observeRect: (listener: (rect: DOMRect | null) => void) =>
        this.capabilities.trackRange(() => {
          const live = view.state.field(composerSessionField, false)?.session;
          if (!live || live.id !== id) return null;
          return { from: live.anchor.to, to: live.anchor.to, assoc: -1 };
        }, listener),
    };
  }

  private pick(
    sessionId: number,
    stepId: string,
    value: string | null,
  ): void {
    const state = this.view.state;
    const session = state.field(composerSessionField, false)?.session ?? null;
    if (!session || session.id !== sessionId) return;
    // Generic prompt (ADR-0141): the resolver continuation owns the write
    // and closes the session as part of it; a cancel closes first so a
    // slash-origin Esc can reopen the completion afterwards.
    if (session.prompt) {
      if (session.step.id !== stepId) return;
      const resolver = takePromptResolver(sessionId);
      if (value === null) {
        this.view.dispatch({
          effects: closeComposerSessionEffect.of("cancel"),
        });
        resolver?.(null);
        this.view.focus();
        return;
      }
      resolver?.(value);
      this.view.focus();
      return;
    }
    if (value === null) {
      this.view.dispatch({
        effects: closeComposerSessionEffect.of("cancel"),
      });
      return;
    }
    // A stale click on a step the user already left changes nothing.
    if (session.step.id !== stepId) return;
    const flow = composerFlow(session.flowId);
    if (!flow) return;
    const option = flow.pick(stepId, value);
    if (!option) return;

    if (session.policy === "eager") {
      const spec = flow.write(state, session.anchor.to, [option]);
      const answer: StateEffect<unknown>[] = [
        composerAnswerEffect.of({ stepId, option }),
      ];
      if (flow.closeOnPick) {
        answer.push(closeComposerSessionEffect.of("resolved"));
      }
      this.dispatchWrite(spec, answer);
      // A press inside the popover can leave DOM focus on the floating
      // container; the selection moved, but an unfocused CodeMirror paints no
      // caret. Keep the editor the focused surface for the next keystroke.
      this.view.focus();
      return;
    }

    const skipped = session.skipped.includes(stepId)
      ? session.skipped
      : [...session.skipped, stepId];
    const draft = [...session.draft, option];
    if (flow.derive(state, session.anchor.to, skipped)) {
      this.dispatchWrite(null, [
        composerAnswerEffect.of({ stepId, option }),
      ]);
      this.view.focus();
      return;
    }
    // Last staged pick: commit and close in ONE transaction, so the whole
    // draft is a single undo step and a skipped-everything draft still ends.
    const spec = flow.write(state, session.anchor.to, draft);
    this.dispatchWrite(spec, [
      composerAnswerEffect.of({ stepId, option }),
      closeComposerSessionEffect.of("resolved"),
    ]);
    this.view.focus();
  }

  /** One transaction for a flow write and its state effects; a flow that
   *  writes nothing still dispatches the effects. */
  private dispatchWrite(
    spec: WriteSpec | null,
    effects: StateEffect<unknown>[],
  ): void {
    if (spec) applyWrite(this.view, { ...spec, effects });
    else this.view.dispatch({ effects });
  }
}

/** The composer surface: the session field plus the trigger/anchoring plugin.
 *  Without a host callback the overlay cannot exist, so nothing is installed
 *  (preview panes and canvas cards stay inert). */
export function composerExtension(host: ComposerHost = {}): Extension {
  if (!host.onComposerStep) return [];
  return [
    composerSessionField,
    ViewPlugin.fromClass(
      class extends ComposerPlugin {
        constructor(view: EditorView) {
          super(view, host);
        }
      },
    ),
    highlightColorTrigger,
  ];
}
