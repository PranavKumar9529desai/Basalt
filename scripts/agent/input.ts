/**
 * Shared pointer and keyboard primitives for scenarios and scratch probes.
 *
 * Built on the one CDP client (`scripts/agent/cdp.ts`): no WebSocket code and
 * no per-script mouse/key helper copies. Drag and click always release the
 * pointer in `finally`; failed drags also send Escape to dismiss drag state.
 */
import type { Cdp } from "./cdp";

export interface Point {
  x: number;
  y: number;
}

export type MouseButton = "left" | "right" | "middle";

export interface PressKeysOptions {
  /** Delay between chained key chords, in milliseconds. */
  delayMs?: number;
  /** Extra CDP modifier bitmask (Alt=1, Ctrl=2, Meta=4, Shift=8). */
  modifiers?: number;
  /** Hold each key down for this long before keyUp. */
  holdMs?: number;
}

export interface HoverOptions {
  modifiers?: number;
}

export interface ClickOptions extends HoverOptions {
  button?: MouseButton;
  clickCount?: number;
}

export interface DragOptions extends ClickOptions {
  /** Intermediate mouse-move samples between press and release. */
  steps?: number;
  /** Delay between moves, in milliseconds. */
  delayMs?: number;
  /** Dwell after pressing before moving, in milliseconds. */
  holdMs?: number;
  /** Dwell at the destination before releasing, in milliseconds. */
  settleMs?: number;
  /** Override Escape cleanup behavior on failure (default true). */
  escapeOnError?: boolean;
}

interface KeyDefinition {
  key: string;
  code: string;
  keyCode: number;
  text?: string;
}

export const MODIFIER_BITS = {
  Alt: 1,
  Control: 2,
  Meta: 4,
  Shift: 8,
} as const;

const NAMED_KEYS: Record<string, KeyDefinition> = {
  Enter: { key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
  Escape: { key: "Escape", code: "Escape", keyCode: 27 },
  Tab: { key: "Tab", code: "Tab", keyCode: 9 },
  Backspace: { key: "Backspace", code: "Backspace", keyCode: 8 },
  Delete: { key: "Delete", code: "Delete", keyCode: 46 },
  Insert: { key: "Insert", code: "Insert", keyCode: 45 },
  Home: { key: "Home", code: "Home", keyCode: 36 },
  End: { key: "End", code: "End", keyCode: 35 },
  PageUp: { key: "PageUp", code: "PageUp", keyCode: 33 },
  PageDown: { key: "PageDown", code: "PageDown", keyCode: 34 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", keyCode: 39 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
  Left: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 },
  Up: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
  Right: { key: "ArrowRight", code: "ArrowRight", keyCode: 39 },
  Down: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
  Space: { key: " ", code: "Space", keyCode: 32, text: " " },
};

const PUNCTUATION: Record<string, { code: string; keyCode: number }> = {
  ",": { code: "Comma", keyCode: 188 },
  ".": { code: "Period", keyCode: 190 },
  "/": { code: "Slash", keyCode: 191 },
  ";": { code: "Semicolon", keyCode: 186 },
  "'": { code: "Quote", keyCode: 222 },
  "[": { code: "BracketLeft", keyCode: 219 },
  "]": { code: "BracketRight", keyCode: 221 },
  "\\": { code: "Backslash", keyCode: 220 },
  "-": { code: "Minus", keyCode: 189 },
  "=": { code: "Equal", keyCode: 187 },
  "`": { code: "Backquote", keyCode: 192 },
  "+": { code: "Equal", keyCode: 187, },
};

function keyDefinition(token: string): KeyDefinition {
  if (NAMED_KEYS[token]) return NAMED_KEYS[token];
  const fMatch = /^F(\d{1,2})$/.exec(token);
  if (fMatch) {
    const n = Number(fMatch[1]);
    if (n >= 1 && n <= 12) {
      return { key: token, code: token, keyCode: 111 + n };
    }
  }
  if (token.length === 1) {
    const upper = token.toUpperCase();
    if (/[A-Z]/.test(upper)) {
      return { key: token, code: `Key${upper}`, keyCode: upper.charCodeAt(0), text: token };
    }
    if (/[0-9]/.test(token)) {
      return { key: token, code: `Digit${token}`, keyCode: token.charCodeAt(0), text: token };
    }
    const punct = PUNCTUATION[token];
    if (punct) {
      return { key: token, code: punct.code, keyCode: punct.keyCode, text: token };
    }
  }
  return { key: token, code: token, keyCode: 0 };
}

function parseChord(chord: string): { definition: KeyDefinition; modifiers: number } {
  const tokens = chord === "+" ? ["+"] : chord.split("+").map((part) => part.trim());
  let modifiers = 0;
  while (tokens.length > 1) {
    const token = tokens[0]!;
    const modifier =
      token === "Alt" || token === "Option"
        ? MODIFIER_BITS.Alt
        : token === "Control" || token === "Ctrl"
          ? MODIFIER_BITS.Control
          : token === "Meta" || token === "Cmd" || token === "Command" || token === "Super"
            ? MODIFIER_BITS.Meta
            : token === "Shift"
              ? MODIFIER_BITS.Shift
              : 0;
    if (modifier === 0) break;
    modifiers |= modifier;
    tokens.shift();
  }
  const keyToken = tokens.join("+");
  return { definition: keyDefinition(keyToken), modifiers };
}

function buttonMask(button: MouseButton): number {
  return button === "left" ? 1 : button === "right" ? 2 : 4;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

/** Send one key chord or a sequence of chords, releasing each key in finally. */
export async function pressKeys(
  cdp: Cdp,
  keys: string | string[],
  options: PressKeysOptions = {},
): Promise<void> {
  const chords = Array.isArray(keys) ? keys : [keys];
  for (let index = 0; index < chords.length; index += 1) {
    const chord = chords[index]!;
    const { definition, modifiers } = parseChord(chord);
    const activeModifiers = (options.modifiers ?? 0) | modifiers;
    const text =
      activeModifiers === 0 || (activeModifiers & ~MODIFIER_BITS.Shift) === 0
        ? definition.text
        : undefined;
    const down: Record<string, unknown> = {
      type: text !== undefined ? "keyDown" : "rawKeyDown",
      key: definition.key,
      code: definition.code,
      windowsVirtualKeyCode: definition.keyCode,
      nativeVirtualKeyCode: definition.keyCode,
      modifiers: activeModifiers,
    };
    if (text !== undefined) down.text = text;
    const up: Record<string, unknown> = {
      type: "keyUp",
      key: definition.key,
      code: definition.code,
      windowsVirtualKeyCode: definition.keyCode,
      nativeVirtualKeyCode: definition.keyCode,
      modifiers: activeModifiers,
    };
    let pressed = false;
    try {
      await cdp.send("Input.dispatchKeyEvent", down);
      pressed = true;
      if (options.holdMs) await sleep(options.holdMs);
    } finally {
      if (pressed) {
        await cdp.send("Input.dispatchKeyEvent", up).catch(() => undefined);
      }
    }
    if (index < chords.length - 1 && options.delayMs) await sleep(options.delayMs);
  }
}

/** Move the pointer to an absolute viewport coordinate without clicking. */
export async function hoverAt(
  cdp: Cdp,
  x: number,
  y: number,
  options: HoverOptions = {},
): Promise<void> {
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x,
    y,
    button: "none",
    buttons: 0,
    modifiers: options.modifiers ?? 0,
  });
}

/** Click at an absolute viewport coordinate, always releasing the button. */
export async function clickAt(
  cdp: Cdp,
  x: number,
  y: number,
  options: ClickOptions = {},
): Promise<void> {
  const button = options.button ?? "left";
  const clickCount = options.clickCount ?? 1;
  const modifiers = options.modifiers ?? 0;
  const base = {
    x,
    y,
    button,
    clickCount,
    modifiers,
  };
  await hoverAt(cdp, x, y, { modifiers });
  let pressed = false;
  try {
    await cdp.send("Input.dispatchMouseEvent", {
      ...base,
      type: "mousePressed",
      buttons: buttonMask(button),
    });
    pressed = true;
  } finally {
    if (pressed) {
      try {
        await cdp.send("Input.dispatchMouseEvent", {
          ...base,
          type: "mouseReleased",
          buttons: 0,
        });
        pressed = false;
      } catch {
        // The error from the press/release surfaces to the caller; the finally
        // release below is best-effort cleanup.
      }
    }
    if (pressed) {
      await cdp
        .send("Input.dispatchMouseEvent", {
          ...base,
          type: "mouseReleased",
          buttons: 0,
        })
        .catch(() => undefined);
    }
  }
}

/**
 * Press at `from`, move through interpolated samples, release at `to`. Pointer
 * release and Escape cleanup run in `finally`, so a failed drag never leaves
 * the browser or app stuck in a drag session.
 */
export async function drag(
  cdp: Cdp,
  from: Point,
  to: Point,
  options: DragOptions = {},
): Promise<void> {
  const button = options.button ?? "left";
  const clickCount = options.clickCount ?? 1;
  const modifiers = options.modifiers ?? 0;
  const steps = Math.max(1, Math.floor(options.steps ?? 12));
  const mask = buttonMask(button);
  const base = { button, clickCount, modifiers };
  let pressed = false;
  let completed = false;
  try {
    await hoverAt(cdp, from.x, from.y, { modifiers });
    await cdp.send("Input.dispatchMouseEvent", {
      ...base,
      type: "mousePressed",
      x: from.x,
      y: from.y,
      buttons: mask,
    });
    pressed = true;
    if (options.holdMs) await sleep(options.holdMs);
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      await cdp.send("Input.dispatchMouseEvent", {
        ...base,
        type: "mouseMoved",
        x,
        y,
        buttons: mask,
      });
      if (options.delayMs) await sleep(options.delayMs);
    }
    if (options.settleMs) await sleep(options.settleMs);
    await cdp.send("Input.dispatchMouseEvent", {
      ...base,
      type: "mouseReleased",
      x: to.x,
      y: to.y,
      buttons: 0,
    });
    pressed = false;
    completed = true;
  } finally {
    if (pressed) {
      await cdp
        .send("Input.dispatchMouseEvent", {
          ...base,
          type: "mouseReleased",
          x: to.x,
          y: to.y,
          buttons: 0,
        })
        .catch(() => undefined);
    }
    if (!completed && options.escapeOnError !== false) {
      await pressKeys(cdp, "Escape").catch(() => undefined);
    }
  }
}
