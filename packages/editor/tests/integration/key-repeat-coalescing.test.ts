import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { defaultKeymap } from "@codemirror/commands";
import { keymap } from "@codemirror/view";
import { keyRepeatCoalescingExtension } from "../../src/input/key-repeat-coalescing";
import {
  clearFramePending,
  handleKeyDownRepeat,
  handleKeyUpRepeat,
  isFramePending,
  isKeyRepeatActive,
  setKeyRepeating,
} from "../../src/preview/key-repeat";

const key = (name: string, repeat: boolean) =>
  new KeyboardEvent("keydown", {
    key: name,
    repeat,
    bubbles: true,
    cancelable: true,
  });

describe("keyRepeatCoalescingExtension", () => {
  let view: EditorView;

  beforeEach(() => {
    setKeyRepeating(false);
    clearFramePending();

    view = new EditorView({
      state: EditorState.create({
        doc: "hello world",
        selection: EditorSelection.cursor(11),
        extensions: [keyRepeatCoalescingExtension, keymap.of(defaultKeymap)],
      }),
      parent: document.body,
    });
  });

  afterEach(() => {
    view.destroy();
    setKeyRepeating(false);
    clearFramePending();
    document.body.replaceChildren();
  });

  it("allows the initial Backspace keystroke through and deletes a character", () => {
    expect(view.state.doc.toString()).toBe("hello world");

    view.contentDOM.dispatchEvent(key("Backspace", false));

    // Initial press deleted the last character
    expect(view.state.doc.toString()).toBe("hello worl");
    expect(isFramePending()).toBe(true);
  });

  it("drops rapid repeat Backspaces while a frame is pending without deleting extra chars", () => {
    // Initial press
    view.contentDOM.dispatchEvent(key("Backspace", false));
    expect(view.state.doc.toString()).toBe("hello worl");
    expect(isFramePending()).toBe(true);

    // Repeat press while frame is still pending
    view.contentDOM.dispatchEvent(key("Backspace", true));

    // Excess repeat was dropped, so no additional character was deleted
    expect(view.state.doc.toString()).toBe("hello worl");
  });

  it("allows the next repeat Backspace once the frame has painted (rAF cleared)", () => {
    // Initial press
    view.contentDOM.dispatchEvent(key("Backspace", false));
    expect(view.state.doc.toString()).toBe("hello worl");

    // Simulate animation frame completing
    clearFramePending();
    expect(isFramePending()).toBe(false);

    // Next repeat is now processed
    view.contentDOM.dispatchEvent(key("Backspace", true));

    expect(view.state.doc.toString()).toBe("hello wor");
    expect(isKeyRepeatActive()).toBe(true);
  });

  it("clears pending frame and deactivates repeat on keyup", () => {
    // Trigger repeat
    view.contentDOM.dispatchEvent(key("Backspace", true));

    // Release key
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keyup", {
        key: "Backspace",
        bubbles: true,
        cancelable: true,
      }),
    );

    expect(isFramePending()).toBe(false);
    expect(isKeyRepeatActive()).toBe(false);
  });

  it("does not flag the initial press as a repeat when both listeners observe the same event", () => {
    // Production registers two observers on contentDOM: the coalescing
    // extension's domEventHandlers and PreviewScheduler's own listener. The
    // same KeyboardEvent object reaches handleKeyDownRepeat twice, microseconds
    // apart — inside the 65ms same-key window. Deriving state twice would make
    // the first press look like a repeat and suppress the preview rebuild.
    const event = key("Backspace", false);

    expect(handleKeyDownRepeat(event)).toBe(false);
    expect(handleKeyDownRepeat(event)).toBe(false);
    expect(isKeyRepeatActive()).toBe(false);
  });

  it("reports the same was-repeating result to both keyup listeners", () => {
    // PreviewScheduler's deferred rebuild-on-release depends on reading this
    // after the extension's handler already reset the repeat flag.
    view.contentDOM.dispatchEvent(key("Backspace", true));
    const event = new KeyboardEvent("keyup", {
      key: "Backspace",
      bubbles: true,
      cancelable: true,
    });

    expect(handleKeyUpRepeat(event)).toBe(true);
    expect(handleKeyUpRepeat(event)).toBe(true);
    expect(isKeyRepeatActive()).toBe(false);
  });

  it("does not drop non-deletion keys", () => {
    const event = key("a", true);
    const defaultPrevented = !view.contentDOM.dispatchEvent(event);

    expect(defaultPrevented).toBe(false);
  });
});
