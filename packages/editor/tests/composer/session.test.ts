/**
 * Composer session behavior (ADR-099 §1–§5): cascade order, eager vs staged
 * commits, single-slot arbitration, and the terminate conditions.
 *
 * Deliberately not covered here: anchor pixels. jsdom has no layout, so
 * `coordsAtPos` correctness is verified in the running app, not by unit test
 * (ADR-099 Consequences).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { history, undo } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { createBasaltGrammar } from "../../src/syntax/registry";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  composerSessionField,
  openComposerSession,
  type ComposerSession,
} from "../../src/composer/session";
import { composerExtension } from "../../src/composer/plugin";
import { TASK_INSERT_FLOW_ID } from "../../src/composer/flows";
import { HIGHLIGHT_COLOR_FLOW_ID } from "../../src/composer/highlight-flow";
import type {
  ComposerCloseReason,
  ComposerResolve,
  ComposerStepRequest,
} from "../../src/composer/types";
import { editorCapabilitiesExtension } from "../../src/capabilities";

// jsdom lacks Range layout; CodeMirror's measure pass calls getClientRects.
if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

interface Published {
  request: ComposerStepRequest;
  resolve: ComposerResolve;
}

interface Harness {
  view: EditorView;
  published: Published[];
  closed: Array<{ id: number; reason: ComposerCloseReason }>;
  session(): ComposerSession | null;
  doc(): string;
  latest(): Published;
}

function harness(
  doc: string,
  caret = doc.length,
  extensions: Extension[] = [],
): Harness {
  const published: Published[] = [];
  const closed: Array<{ id: number; reason: ComposerCloseReason }> = [];
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: caret },
      extensions: [
        history(),
        editorCapabilitiesExtension,
        ...extensions,
        composerExtension({
          onComposerStep: (request, resolve) =>
            published.push({ request, resolve }),
          onComposerClose: (id, reason) => closed.push({ id, reason }),
        }),
      ],
    }),
  });
  return {
    view,
    published,
    closed,
    session: () =>
      view.state.field(composerSessionField, false)?.session ?? null,
    doc: () => view.state.doc.toString(),
    latest: () => published[published.length - 1]!,
  };
}

const live: Harness[] = [];

function open(
  doc: string,
  caret?: number,
  flowId?: string,
): Harness {
  const h = harness(doc, caret);
  live.push(h);
  expect(openComposerSession(h.view, flowId)).toBe(true);
  return h;
}

afterEach(() => {
  for (const h of live.splice(0)) h.view.destroy();
  vi.useRealTimers();
});

describe("task metadata cascade (eager)", () => {
  it("opens on the due step and writes each pick immediately", () => {
    const h = open("- [ ] Ship");
    expect(h.latest().request.step.id).toBe("due");
    expect(h.latest().request.step.surface).toBe("calendar");
    expect(h.latest().request.policy).toBe("eager");

    h.latest().resolve("2026-11-12");
    expect(h.doc()).toBe("- [ ] Ship 📅2026-11-12");
    expect(h.latest().request.step.id).toBe("priority");

    h.latest().resolve("high");
    expect(h.doc()).toBe("- [ ] Ship 📅2026-11-12 ⏫");
    expect(h.latest().request.step.id).toBe("recurrence");

    h.latest().resolve("every-week");
    expect(h.doc()).toBe("- [ ] Ship 📅2026-11-12 ⏫ 🔁every week");
    expect(h.session()).toBeNull();
    expect(h.closed).toEqual([{ id: 1, reason: "resolved" }]);
  });

  it("skips a step the line already satisfies", () => {
    const h = open("- [ ] Ship 📅2024-01-07");
    expect(h.latest().request.step.id).toBe("priority");
  });

  it("ignores an unknown calendar value", () => {
    const h = open("- [ ] Ship");
    h.latest().resolve("none");
    expect(h.doc()).toBe("- [ ] Ship");
    expect(h.session()?.step.id).toBe("due");
  });

  it("re-offers an eager step when its write is undone", () => {
    const h = open("- [ ] Ship");
    h.latest().resolve("2026-11-12");
    expect(h.doc()).toBe("- [ ] Ship 📅2026-11-12");
    expect(h.latest().request.step.id).toBe("priority");

    // Undo removes the signifier; the document is the record, so the date
    // step must come back rather than the cascade pretending it was answered.
    h.view.dispatch({
      changes: { from: 10, to: h.doc().length },
      selection: { anchor: 10 },
      userEvent: "undo",
    });
    expect(h.doc()).toBe("- [ ] Ship");
    expect(h.session()?.step.id).toBe("due");
  });

  it("keeps the caret where the description is typed, and follows it at the append point", () => {
    const atEnd = open("- [ ] Ship");
    atEnd.latest().resolve("2026-11-12");
    expect(atEnd.view.state.selection.main.head).toBe(atEnd.doc().length);

    const midLine = harness("- [ ] Ship the release", 10); // after "Ship"
    live.push(midLine);
    expect(openComposerSession(midLine.view)).toBe(true);
    midLine.latest().resolve("2026-11-12");
    expect(midLine.doc()).toBe("- [ ] Ship the release 📅2026-11-12");
    expect(midLine.view.state.selection.main.head).toBe(10);
  });

  it("leaves earlier picks in place when cancelled", () => {
    const h = open("- [ ] Ship");
    h.latest().resolve("2026-11-12");
    h.latest().resolve(null);

    expect(h.doc()).toBe("- [ ] Ship 📅2026-11-12");
    expect(h.session()).toBeNull();
    expect(h.closed.at(-1)).toMatchObject({ reason: "cancel" });
  });

  it("accepts a priority skip and continues", () => {
    const h = open("- [ ] Ship 📅2024-01-07");
    h.latest().resolve("none");
    expect(h.doc()).toBe("- [ ] Ship 📅2024-01-07");
    expect(h.latest().request.step.id).toBe("recurrence");
  });

  it("closes when the caret leaves the anchor line", () => {
    const h = open("- [ ] Ship\nsecond line", "- [ ] Ship".length);
    h.view.dispatch({ selection: { anchor: h.doc().length } });
    expect(h.session()).toBeNull();
    expect(h.closed.at(-1)?.reason).toBe("invalid");
  });

  it("keeps the anchor at the live line end while the user types", () => {
    const h = open("- [ ] Ship", "- [ ] Ship".length);
    h.view.dispatch({
      changes: { from: 5, insert: " the release" },
      selection: { anchor: 17 },
    });
    const anchor = h.session()?.anchor;
    expect(h.session()?.step.id).toBe("due");
    expect(anchor?.to).toBe(h.doc().length);
  });

  it("does not open when the line already answers every step", () => {
    const h = harness("- [ ] Ship 📅2024-01-07 ⏫ 🔁every week");
    live.push(h);
    expect(openComposerSession(h.view)).toBe(false);
    expect(h.published).toHaveLength(0);
  });

  it("refuses to open inside a rendered query fence", () => {
    const doc = "```tasks\n- [ ] foreign row\n```";
    const caret = doc.indexOf("foreign");
    const h = harness(doc, caret, [markdown({ base: markdownLanguage })]);
    live.push(h);
    ensureSyntaxTree(h.view.state, doc.length);
    expect(openComposerSession(h.view)).toBe(false);
    expect(h.published).toHaveLength(0);
  });
});

describe("highlight colors", () => {
  it("offers the palette and closes after one pick", () => {
    const h = harness("==text==", "==text==".length, [
      markdown({
        base: markdownLanguage,
        extensions: createBasaltGrammar(),
      }),
    ]);
    live.push(h);
    ensureSyntaxTree(h.view.state, "==text==".length);
    expect(openComposerSession(h.view, HIGHLIGHT_COLOR_FLOW_ID)).toBe(true);

    const step = h.latest().request.step;
    expect(step.surface).toBe("swatches");
    expect(step.title).toBe("");
    expect(step.value).toBe("default");
    expect(step.options.map((option) => option.id)).toEqual([
      "default",
      "red",
      "orange",
      "yellow",
      "green",
      "blue",
      "purple",
    ]);
    expect(step.options[1]?.swatch).toBe("red");

    h.latest().resolve("red");
    expect(h.doc()).toBe("==🔴text==");
    expect(h.view.state.selection.main.head).toBe("==🔴text==".length);
    expect(h.session()).toBeNull();
    expect(h.closed.at(-1)).toMatchObject({ reason: "resolved" });

    // A second visit finds the stored color and can clear it.
    expect(openComposerSession(h.view, HIGHLIGHT_COLOR_FLOW_ID)).toBe(true);
    expect(h.latest().request.step.value).toBe("red");
    h.latest().resolve("default");
    expect(h.doc()).toBe("==text==");
    expect(h.session()).toBeNull();
  });

  it("opens on an opening pair at the start of a line", () => {
    const doc = "text\n==";
    const h = harness(doc, doc.length);
    live.push(h);
    expect(openComposerSession(h.view, HIGHLIGHT_COLOR_FLOW_ID)).toBe(true);
    expect(h.latest().request.step.value).toBe("default");
  });

  it("colors a highlight that is still being typed", () => {
    const h = harness("==", 2);
    live.push(h);
    expect(openComposerSession(h.view, HIGHLIGHT_COLOR_FLOW_ID)).toBe(true);

    h.latest().resolve("blue");
    expect(h.doc()).toBe("==🔵");
    expect(h.session()).toBeNull();

    expect(openComposerSession(h.view, HIGHLIGHT_COLOR_FLOW_ID)).toBe(true);
    expect(h.latest().request.step.value).toBe("blue");
    h.latest().resolve("purple");
    expect(h.doc()).toBe("==🟣");
  });

  it("does not open on the == that closes a highlight", () => {
    vi.useFakeTimers();
    const doc = "==text=";
    const h = harness(doc, doc.length, [
      markdown({
        base: markdownLanguage,
        extensions: createBasaltGrammar(),
      }),
    ]);
    live.push(h);
    ensureSyntaxTree(h.view.state, doc.length);

    // The second `=` of the closing pair: one opener already precedes it.
    h.view.dispatch({
      changes: { from: doc.length, insert: "=" },
      selection: { anchor: doc.length + 1 },
      userEvent: "input.type",
    });
    vi.runAllTimers();
    expect(h.doc()).toBe("==text==");
    expect(h.session()).toBeNull();
    expect(h.published).toHaveLength(0);
  });

  it("does not open on a closer typed on its own line", () => {
    vi.useFakeTimers();
    const doc = "==text\n";
    const h = harness(doc, doc.length, [
      markdown({
        base: markdownLanguage,
        extensions: createBasaltGrammar(),
      }),
    ]);
    live.push(h);
    ensureSyntaxTree(h.view.state, doc.length);

    // Two `=` strokes at the start of line 2: the opener sits above, so the
    // pair closes the highlight instead of starting a new one.
    h.view.dispatch({
      changes: { from: doc.length, insert: "=" },
      selection: { anchor: doc.length + 1 },
      userEvent: "input.type",
    });
    vi.runAllTimers();
    h.view.dispatch({
      changes: { from: doc.length + 1, insert: "=" },
      selection: { anchor: doc.length + 2 },
      userEvent: "input.type",
    });
    vi.runAllTimers();
    expect(h.doc()).toBe("==text\n==");
    expect(h.session()).toBeNull();
    expect(h.published).toHaveLength(0);
  });

  it("does not open on a stray == typed right after a closed highlight", () => {
    vi.useFakeTimers();
    const doc = "==text==";
    const h = harness(doc, doc.length, [
      markdown({
        base: markdownLanguage,
        extensions: createBasaltGrammar(),
      }),
    ]);
    live.push(h);
    ensureSyntaxTree(h.view.state, doc.length);

    // First `=` skips over the existing closing pair; the second one is a
    // stray character and must not offer colors.
    h.view.dispatch({
      changes: { from: doc.length, insert: "=" },
      selection: { anchor: doc.length + 1 },
      userEvent: "input.type",
    });
    vi.runAllTimers();
    expect(h.session()).toBeNull();
    expect(h.published).toHaveLength(0);
  });

  it("refuses the palette inside a code fence", () => {
    const doc = "```\n==\n```";
    const h = harness(doc, doc.indexOf("==") + 2, [
      markdown({ base: markdownLanguage }),
    ]);
    live.push(h);
    ensureSyntaxTree(h.view.state, doc.length);
    expect(openComposerSession(h.view, HIGHLIGHT_COLOR_FLOW_ID)).toBe(false);
  });

  it("opens on an opening == and not on pasted text", () => {
    vi.useFakeTimers();
    const h = harness("");
    live.push(h);

    h.view.dispatch({
      changes: { from: 0, insert: "==" },
      selection: { anchor: 2 },
      userEvent: "input.type",
    });
    vi.runAllTimers();
    expect(h.published.at(-1)?.request.flowId).toBe(HIGHLIGHT_COLOR_FLOW_ID);
    h.latest().resolve(null);
    expect(h.session()).toBeNull();

    // Paste is not typing: no palette.
    h.view.dispatch({
      changes: { from: 2, insert: "==" },
      selection: { anchor: 4 },
      userEvent: "input.paste",
    });
    vi.runAllTimers();
    expect(h.session()).toBeNull();
  });
});

describe("quick capture (staged)", () => {
  it("writes the whole draft in one undo step on the last pick", () => {
    const h = open("", 0, TASK_INSERT_FLOW_ID);
    expect(h.latest().request.policy).toBe("staged");
    expect(h.doc()).toBe("");

    h.latest().resolve("2026-11-12");
    expect(h.doc()).toBe("");
    expect(h.latest().request.draft).toEqual(["2026-11-12"]);

    h.latest().resolve("high");
    expect(h.doc()).toBe("");

    h.latest().resolve("every-week");
    const committed = "- [ ] 📅2026-11-12 ⏫ 🔁every week";
    expect(h.doc()).toBe(committed);
    expect(h.view.state.selection.main.head).toBe("- [ ] ".length);
    expect(h.session()).toBeNull();

    undo(h.view);
    expect(h.doc()).toBe("");
  });

  it("rolls the draft back on cancel", () => {
    const h = open("", 0, TASK_INSERT_FLOW_ID);
    h.latest().resolve("2026-11-12");
    h.latest().resolve(null);
    expect(h.doc()).toBe("");
    expect(h.closed.at(-1)?.reason).toBe("cancel");
  });

  it("appends below an occupied line", () => {
    const h = open("Buy milk", 8, TASK_INSERT_FLOW_ID);
    h.latest().resolve("2026-11-12");
    h.latest().resolve("none");
    h.latest().resolve("none");
    expect(h.doc()).toBe("Buy milk\n- [ ] 📅2026-11-12");
  });
});

describe("single slot app-wide", () => {
  it("replaces an eager session in another editor", () => {
    const first = open("- [ ] First");
    const second = harness("- [ ] Second");
    live.push(second);

    expect(openComposerSession(second.view)).toBe(true);
    expect(first.session()).toBeNull();
    expect(first.closed.at(-1)?.reason).toBe("replaced");
    expect(second.session()?.step.id).toBe("due");
  });

  it("rejects a new open while a staged draft is non-empty", () => {
    const first = open("", 0, TASK_INSERT_FLOW_ID);
    first.latest().resolve("2026-11-12");

    const second = harness("- [ ] Second");
    live.push(second);
    expect(openComposerSession(second.view)).toBe(false);
    expect(second.session()).toBeNull();
    expect(first.session()?.draft).toHaveLength(1);
  });

  it("re-renders the step after a stale resolve is ignored", () => {
    const h = open("- [ ] Ship");
    const due = h.latest();
    due.resolve("2026-11-12");
    const priority = h.latest();
    expect(priority.request.step.id).toBe("priority");

    // A late click on the date step must not write a second date.
    due.resolve("2026-11-13");
    expect(h.doc()).toBe("- [ ] Ship 📅2026-11-12");
    expect(h.latest().request.step.id).toBe("priority");
  });
});

describe("fresh-task trigger", () => {
  it("opens the cascade when a checkbox line becomes fresh", () => {
    vi.useFakeTimers();
    const h = harness("");
    live.push(h);

    h.view.dispatch({
      changes: { from: 0, insert: "- [ ]" },
      selection: { anchor: 5 },
      userEvent: "input.type",
    });
    vi.runAllTimers();

    expect(h.published).toHaveLength(1);
    expect(h.latest().request.step.id).toBe("due");
  });

  it("opens when typing in a task line reached by a pointer selection", () => {
    vi.useFakeTimers();
    const h = harness("- [ ] new task", 5);
    live.push(h);

    // A click moves the caret into the description with no user event. It
    // must not consume the line's one offer: the next typed stroke opens.
    h.view.dispatch({ selection: { anchor: 12 } });
    h.view.dispatch({
      changes: { from: 12, insert: "!" },
      selection: { anchor: 13 },
      userEvent: "input.type",
    });
    vi.runAllTimers();

    expect(h.published).toHaveLength(1);
    expect(h.latest().request.flowId).toBe("task-metadata");
  });

  it("opens when typing the description of an Enter-continued checkbox", () => {
    vi.useFakeTimers();
    const h = harness("- [ ] task\n", 11);
    live.push(h);

    // Markdown list continuation appends the next empty checkbox with a plain
    // `input` event, not `input.type`; the description stroke is the offer.
    h.view.dispatch({
      changes: { from: 11, insert: "- [ ] " },
      selection: { anchor: 17 },
      userEvent: "input",
    });
    vi.runAllTimers();
    expect(h.published).toHaveLength(0);

    h.view.dispatch({
      changes: { from: 17, insert: "next" },
      selection: { anchor: 21 },
      userEvent: "input.type",
    });
    vi.runAllTimers();
    expect(h.published).toHaveLength(1);
    expect(h.latest().request.flowId).toBe("task-metadata");
  });

  it("opens on the first typed stroke of an existing task line", () => {
    vi.useFakeTimers();
    const h = harness("- [ ] open task", 13);
    live.push(h);

    // Opening a note leaves the caret wherever it was; no transaction marks
    // the line as visited. Typing in its description offers the cascade.
    h.view.dispatch({
      changes: { from: 13, insert: "!" },
      selection: { anchor: 14 },
      userEvent: "input.type",
    });
    vi.runAllTimers();

    expect(h.published).toHaveLength(1);
  });

  it("does not open while typing in a finished task", () => {
    vi.useFakeTimers();
    const h = harness("- [x] done task", 8);
    live.push(h);

    h.view.dispatch({
      changes: { from: 8, insert: "!" },
      selection: { anchor: 9 },
      userEvent: "input.type",
    });
    vi.runAllTimers();

    expect(h.published).toHaveLength(0);
    expect(h.session()).toBeNull();
  });

  it("ignores a fresh checkbox that appears without user input", () => {
    vi.useFakeTimers();
    const h = harness("");
    live.push(h);

    h.view.dispatch({
      changes: { from: 0, insert: "- [ ]" },
      selection: { anchor: 5 },
      userEvent: "undo",
    });
    vi.runAllTimers();
    expect(h.published).toHaveLength(0);
  });

  it("does not open while the caret is inside the checkbox", () => {
    vi.useFakeTimers();
    const h = harness("- [x]", 3);
    live.push(h);

    // Rewrite the status to a todo box; the caret lands between the brackets.
    h.view.dispatch({
      changes: { from: 3, to: 4, insert: " " },
      selection: { anchor: 4 },
      userEvent: "input.type",
    });
    vi.runAllTimers();
    expect(h.doc()).toBe("- [ ]");
    expect(h.published).toHaveLength(0);
    expect(h.session()).toBeNull();
  });

  it("closes when the caret moves into the checkbox", () => {
    const h = harness("- [ ]", 5);
    live.push(h);
    expect(openComposerSession(h.view)).toBe(true);

    h.view.dispatch({ selection: { anchor: 4 } });
    expect(h.session()).toBeNull();
    expect(h.closed.at(-1)).toMatchObject({ reason: "invalid" });
  });

  it("ignores a fresh checkbox inserted by a completion (not typed)", () => {
    vi.useFakeTimers();
    const h = harness("");
    live.push(h);

    h.view.dispatch({
      changes: { from: 0, insert: "- [ ]" },
      selection: { anchor: 5 },
      userEvent: "input.complete",
    });
    vi.runAllTimers();
    expect(h.published).toHaveLength(0);
  });

  it("re-arms the trigger after the caret leaves a dismissed line", () => {
    vi.useFakeTimers();
    const h = harness("- [ ]\n\n", 5);
    live.push(h);

    expect(openComposerSession(h.view)).toBe(true);
    h.latest().resolve(null); // cancel on line 1
    expect(h.session()).toBeNull();

    // Leave the line (clears suppression), then replace the task with a new
    // checkbox typed on the same line.
    h.view.dispatch({ selection: { anchor: 7 } }); // line 2
    h.view.dispatch({
      changes: { from: 0, to: 5, insert: "" },
      selection: { anchor: 0 },
      userEvent: "input.type",
    });

    h.published.length = 0;
    h.view.dispatch({
      changes: { from: 0, insert: "- [ ]" },
      selection: { anchor: 5 },
      userEvent: "input.type",
    });
    vi.runAllTimers();
    expect(h.published).toHaveLength(1);
    expect(h.latest().request.flowId).toBe("task-metadata");
  });

  it("opens when the description was typed before the deferred open ran", () => {
    vi.useFakeTimers();
    const h = harness("");
    live.push(h);

    // The whole line arrives in one typing transaction; the deferred open
    // must not require the description to still be empty.
    h.view.dispatch({
      changes: { from: 0, insert: "- [ ] new task" },
      selection: { anchor: 14 },
      userEvent: "input.type",
    });
    vi.runAllTimers();
    expect(h.published).toHaveLength(1);
    expect(h.latest().request.flowId).toBe("task-metadata");
  });

  it("does not reopen after Escape until the caret leaves the line", () => {
    vi.useFakeTimers();
    const h = harness("");
    live.push(h);

    h.view.dispatch({
      changes: { from: 0, insert: "- [ ]" },
      selection: { anchor: 5 },
      userEvent: "input.type",
    });
    vi.runAllTimers();
    h.latest().resolve(null);
    expect(h.session()).toBeNull();

    // Typing a description, then deleting it, leaves the line fresh again.
    h.view.dispatch({
      changes: { from: 5, insert: "x" },
      selection: { anchor: 6 },
      userEvent: "input.type",
    });
    h.view.dispatch({
      changes: { from: 5, to: 6 },
      selection: { anchor: 5 },
      userEvent: "input.delete",
    });
    vi.runAllTimers();
    expect(h.published).toHaveLength(1);
  });
});
