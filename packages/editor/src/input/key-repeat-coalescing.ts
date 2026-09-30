/**
 * Frame-gated key repeat coalescing extension (ADR-040).
 *
 * WebKitGTK on Linux Wayland does not automatically coalesce or discard
 * auto-repeat keydown events when the repeat rate (e.g. 40 Hz / 25ms)
 * outpaces browser frame rendering. This extension intercepts repeating
 * deletion keys (Backspace / Delete) and drops intermediate events if the
 * previous deletion has not yet finished painting to an animation frame.
 *
 * Keeps the OS/webview event queue completely empty so deletion stops
 * instantaneously when the key is physically released (zero overshoot).
 */
import { EditorView } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import {
  handleKeyUpRepeat,
  setKeyRepeating,
  shouldDropRepeatKey,
} from "../preview/key-repeat";

export const keyRepeatCoalescingExtension: Extension =
  EditorView.domEventHandlers({
    keydown(e: KeyboardEvent) {
      if (shouldDropRepeatKey(e)) {
        e.preventDefault();
        return true;
      }
      return false;
    },
    // Both reset the frame window via setKeyRepeating(false).
    keyup(e: KeyboardEvent) {
      handleKeyUpRepeat(e);
      return false;
    },
    blur() {
      setKeyRepeating(false);
      return false;
    },
  });
