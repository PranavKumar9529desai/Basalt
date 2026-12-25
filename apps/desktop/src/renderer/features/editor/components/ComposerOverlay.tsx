/* eslint-disable jsx-a11y/prefer-tag-over-role -- ADR-099 requires a non-modal
   dialog/listbox anchored to a document position. Native <dialog> is modal and
   focus-trapping, and <select>/<datalist> cannot render a calendar or a grid. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useKeybindingScope } from "@workspace/keybindings/react";
import {
  commitComposerStep,
  dismissComposerStep,
  getComposerStep,
  moveComposerStep,
  subscribeComposerStep,
} from "../lib/composerOverlay";
import {
  mountComposerOverlay,
  type ComposerOverlayHandle,
} from "./ComposerOverlay.native";

/**
 * The composer's structure surface (ADR-099 §1): calendar, priority and
 * recurrence steps, anchored at a document position and rendered at body level
 * so no CodeMirror list limit applies. Thin React adapter over
 * `mountComposerOverlay` for keyboard-scope registration and the overlay host
 * (wrapper cleanup deferred to #647).
 */
export function ComposerOverlay() {
  const handleRef = useRef<ComposerOverlayHandle | null>(null);
  const [, rerender] = useState(0);

  useLayoutEffect(() => {
    const handle = mountComposerOverlay();
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useEffect(() => {
    return subscribeComposerStep(() => rerender((count) => count + 1));
  }, []);

  const pending = getComposerStep();
  const isCalendar = pending?.request.step.surface === "calendar";
  const gridColumns =
    pending?.request.step.surface === "grid"
      ? (pending.request.step.gridColumns ?? 8)
      : 1;

  useKeybindingScope(
    {
      Escape: () => {
        dismissComposerStep();
        return true;
      },
      Enter: () => {
        commitComposerStep();
        return true;
      },
      ArrowLeft: () => {
        moveComposerStep(-1);
        return true;
      },
      ArrowRight: () => {
        moveComposerStep(1);
        return true;
      },
      ArrowUp: () => {
        moveComposerStep(isCalendar ? -7 : -gridColumns);
        return true;
      },
      ArrowDown: () => {
        moveComposerStep(isCalendar ? 7 : gridColumns);
        return true;
      },
    },
    {
      name: "composer-overlay",
      isolate: true,
      enabled: Boolean(pending?.rect),
    },
  );

  return null;
}
