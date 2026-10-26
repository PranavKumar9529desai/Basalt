import { describe, expect, it } from "vitest";
import { parseHotkey } from "../src/hotkey-parser";
import {
  matchesHotkey,
  shouldIgnoreKeyboardEvent,
} from "../src/matcher";

describe("matcher — shouldIgnoreKeyboardEvent", () => {
  it("ignores in-flight IME composition events", () => {
    const imeEvent = new KeyboardEvent("keydown", { key: "Enter" });
    Object.defineProperty(imeEvent, "isComposing", { value: true });
    expect(shouldIgnoreKeyboardEvent(imeEvent)).toBe(true);

    const processEvent = new KeyboardEvent("keydown", { key: "Process" });
    expect(shouldIgnoreKeyboardEvent(processEvent)).toBe(true);

    const which229 = new KeyboardEvent("keydown", { which: 229 } as KeyboardEventInit);
    expect(shouldIgnoreKeyboardEvent(which229)).toBe(true);
  });

  it("ignores dead-key accent keystrokes", () => {
    const deadKey = new KeyboardEvent("keydown", { key: "Dead" });
    expect(shouldIgnoreKeyboardEvent(deadKey)).toBe(true);
  });

  it("ignores bare modifier keydowns", () => {
    expect(shouldIgnoreKeyboardEvent(new KeyboardEvent("keydown", { key: "Control" }))).toBe(true);
    expect(shouldIgnoreKeyboardEvent(new KeyboardEvent("keydown", { key: "Shift" }))).toBe(true);
    expect(shouldIgnoreKeyboardEvent(new KeyboardEvent("keydown", { key: "Alt" }))).toBe(true);
    expect(shouldIgnoreKeyboardEvent(new KeyboardEvent("keydown", { key: "Meta" }))).toBe(true);
  });

  it("does not ignore normal character keys", () => {
    expect(shouldIgnoreKeyboardEvent(new KeyboardEvent("keydown", { key: "a" }))).toBe(false);
    expect(shouldIgnoreKeyboardEvent(new KeyboardEvent("keydown", { key: "Escape" }))).toBe(false);
  });
});

describe("matcher — matchesHotkey", () => {
  it("matches hotkeys case-insensitively", () => {
    const parsed = parseHotkey("Ctrl+B", false);
    const event = new KeyboardEvent("keydown", { key: "b", ctrlKey: true });
    expect(matchesHotkey(parsed, event)).toBe(true);

    const eventUpper = new KeyboardEvent("keydown", { key: "B", ctrlKey: true });
    expect(matchesHotkey(parsed, eventUpper)).toBe(true);
  });

  it("rejects when modifiers do not match", () => {
    const parsed = parseHotkey("Ctrl+B", false);
    const eventWithAlt = new KeyboardEvent("keydown", { key: "b", ctrlKey: true, altKey: true });
    expect(matchesHotkey(parsed, eventWithAlt)).toBe(false);
  });

  it("suppresses standard Ctrl+Alt shortcuts when AltGraph is active", () => {
    const parsed = parseHotkey("Ctrl+Alt+S", false);
    const event = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, altKey: true });
    (event as unknown as { getModifierState: (k: string) => boolean }).getModifierState = (k) => k === "AltGraph";

    expect(matchesHotkey(parsed, event)).toBe(false);
  });

  it("matches shifted symbols like Ctrl++ (Zoom In) when Shift is pressed on standard keyboards", () => {
    const parsed = parseHotkey("Ctrl++", false);
    // On US keyboard, Ctrl++ requires pressing Ctrl + Shift + =
    const event = new KeyboardEvent("keydown", { key: "+", ctrlKey: true, shiftKey: true });
    expect(matchesHotkey(parsed, event)).toBe(true);

    // If key event produces '=' with Shift
    const eventEqual = new KeyboardEvent("keydown", { key: "=", ctrlKey: true, shiftKey: true });
    expect(matchesHotkey(parsed, eventEqual)).toBe(true);
  });

  it("matches Ctrl+Shift+\\ when key produces '|'", () => {
    const parsed = parseHotkey("Ctrl+Shift+\\", false);
    const event = new KeyboardEvent("keydown", { key: "|", ctrlKey: true, shiftKey: true });
    expect(matchesHotkey(parsed, event)).toBe(true);
  });
});
