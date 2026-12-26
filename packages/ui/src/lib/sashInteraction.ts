import { acquireDragShield } from "./dragShield";

export type SashOrientation = "vertical" | "horizontal";

export type SashSource = "pointer" | "keyboard";

export type SashCancelReason = "escape" | "pointer-cancel";

export type SashResetSource = "double-click" | "double-tap" | "reset";

export type SashInteractionState =
  | "enabled"
  | "at-minimum"
  | "at-maximum"
  | "disabled";

export interface SashDelta {
  dx: number;
  dy: number;
}

export interface SashLifecycleEvent {
  source: SashSource;
}

export interface SashCancelEvent {
  reason: SashCancelReason;
}

export interface SashResetEvent {
  source: SashResetSource;
}

export interface SashHandlers {
  onStart?: (event: SashLifecycleEvent) => void;
  onChange?: (delta: SashDelta) => void;
  onEnd?: (event: SashLifecycleEvent) => void;
  onCancel?: (event: SashCancelEvent) => void;
  onReset?: (event: SashResetEvent) => void;
}

export interface SashFrameScheduler {
  request: (callback: () => void) => number;
  cancel: (handle: number) => void;
}

export interface SashOptions extends SashHandlers {
  orientation: SashOrientation;
  label?: string;
  frameScheduler?: SashFrameScheduler;
  haptics?: (durationMs: number) => void;
  step?: number;
  shiftStep?: number;
  longPressDelay?: number;
}

export interface SashInteraction {
  start(source?: SashSource): void;
  change(delta: SashDelta): void;
  end(source?: SashSource): void;
  cancel(reason?: SashCancelReason): void;
  reset(source?: SashResetSource): void;
  readonly state: SashInteractionState;
  setState(state: SashInteractionState): void;
  dispose(): void;
}

export const SASH_HIT_TARGET_PX = 4;
export const SASH_KEYBOARD_STEP_PX = 10;
export const SASH_SHIFT_STEP_PX = 50;
export const SASH_TOUCH_LONG_PRESS_MS = 300;
export const SASH_TOUCH_SLOP_PX = 8;
export const SASH_DOUBLE_TAP_MS = 300;
export const SASH_HAPTIC_MS = 10;

const browserFrames: SashFrameScheduler = Object.freeze({
  request: (callback: () => void) => requestAnimationFrame(callback),
  cancel: (handle: number) => cancelAnimationFrame(handle),
});

const browserHaptics = (durationMs: number) => {
  if (typeof navigator !== "undefined") navigator.vibrate?.(durationMs);
};

export function createSashInteraction(
  element: HTMLElement,
  options: SashOptions,
): SashInteraction {
  const frames = options.frameScheduler ?? browserFrames;
  const haptics = options.haptics ?? browserHaptics;
  const step = options.step ?? SASH_KEYBOARD_STEP_PX;
  const shiftStep = options.shiftStep ?? SASH_SHIFT_STEP_PX;
  const longPressDelay = options.longPressDelay ?? SASH_TOUCH_LONG_PRESS_MS;
  let state: SashInteractionState = "enabled";
  let active = false;
  let activeSource: SashSource = "pointer";
  let lastX = 0;
  let lastY = 0;
  let pointerId: number | null = null;
  let touchStartX = 0;
  let touchStartY = 0;
  let touchPending = false;
  let touchTimer: ReturnType<typeof setTimeout> | null = null;
  let lastTapAt: number | null = null;
  let frame: number | null = null;
  let releaseShield: (() => void) | null = null;
  let pending: SashDelta = { dx: 0, dy: 0 };

  element.setAttribute("role", "separator");
  element.setAttribute("aria-orientation", options.orientation);
  element.setAttribute("aria-label", options.label ?? "Resize sash");
  element.setAttribute("tabindex", "0");
  element.style.touchAction = "none";
  element.style.cursor =
    options.orientation === "vertical" ? "col-resize" : "row-resize";
  if (options.orientation === "vertical") {
    element.style.width = `${SASH_HIT_TARGET_PX}px`;
  } else {
    element.style.height = `${SASH_HIT_TARGET_PX}px`;
  }

  const emitPending = () => {
    if (pending.dx === 0 && pending.dy === 0) return;
    const delta = pending;
    pending = { dx: 0, dy: 0 };
    options.onChange?.(delta);
  };

  const change = (delta: SashDelta) => {
    if (!active) return;
    pending.dx += delta.dx;
    pending.dy += delta.dy;
    if (frame === null) {
      frame = frames.request(() => {
        frame = null;
        emitPending();
      });
    }
  };

  const teardown = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancelPointer);
    window.removeEventListener("keydown", onEscape);
    if (touchTimer !== null) clearTimeout(touchTimer);
    if (frame !== null) frames.cancel(frame);
    touchTimer = null;
    frame = null;
    touchPending = false;
    pending = { dx: 0, dy: 0 };
    releaseShield?.();
    releaseShield = null;
    pointerId = null;
    active = false;
  };

  const start = (source: SashSource = "pointer") => {
    if (active || state === "disabled") return;
    active = true;
    activeSource = source;
    if (releaseShield === null) releaseShield = acquireDragShield();
    options.onStart?.({ source });
  };

  const end = (source: SashSource = activeSource) => {
    if (!active) return;
    emitPending();
    teardown();
    options.onEnd?.({ source });
  };

  const cancel = (reason: SashCancelReason = "escape") => {
    if (touchPending) {
      // A pending touch press has no active interaction to report as
      // cancelled; dropping its timer and listeners keeps the deferred start
      // from acquiring a shield after the pointer is already gone.
      teardown();
      return;
    }
    if (!active) return;
    teardown();
    options.onCancel?.({ reason });
  };

  const reset = (source: SashResetSource = "reset") => {
    if (state === "disabled") return;
    if (active) teardown();
    options.onReset?.({ source });
  };

  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    if (touchPending) {
      const moved = Math.hypot(
        event.clientX - touchStartX,
        event.clientY - touchStartY,
      );
      if (moved > SASH_TOUCH_SLOP_PX) teardown();
      lastX = event.clientX;
      lastY = event.clientY;
      return;
    }
    change({ dx: event.clientX - lastX, dy: event.clientY - lastY });
    lastX = event.clientX;
    lastY = event.clientY;
  };

  const onUp = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    if (touchPending) {
      const now = Date.now();
      const isDoubleTap =
        lastTapAt !== null && now - lastTapAt <= SASH_DOUBLE_TAP_MS;
      lastTapAt = isDoubleTap ? null : now;
      teardown();
      if (isDoubleTap) reset("double-tap");
      return;
    }
    onMove(event);
    end("pointer");
  };

  const onCancelPointer = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    cancel("pointer-cancel");
  };

  const onEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") cancel("escape");
  };

  const onDown = (event: PointerEvent) => {
    if (active || state === "disabled") return;
    if (event.button !== 0 || !event.isPrimary) return;
    pointerId = event.pointerId;
    lastX = touchStartX = event.clientX;
    lastY = touchStartY = event.clientY;
    element.setPointerCapture?.(event.pointerId);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancelPointer);
    window.addEventListener("keydown", onEscape);

    if (event.pointerType === "touch") {
      touchPending = true;
      touchTimer = setTimeout(() => {
        touchTimer = null;
        if (!touchPending) return;
        touchPending = false;
        haptics(SASH_HAPTIC_MS);
        start("pointer");
      }, longPressDelay);
      return;
    }

    start("pointer");
  };

  const stepKeys: Record<SashOrientation, Record<string, [number, number]>> = {
    vertical: { ArrowRight: [step, 0], ArrowLeft: [-step, 0] },
    horizontal: { ArrowDown: [0, step], ArrowUp: [0, -step] },
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (state === "disabled") return;
    const direction = stepKeys[options.orientation][event.key];
    if (!direction) return;
    const [dx, dy] = direction;
    const amount = event.shiftKey ? shiftStep / step : 1;
    if (state === "at-maximum" && (dx + dy) * amount > 0) return;
    if (state === "at-minimum" && (dx + dy) * amount < 0) return;
    event.preventDefault();
    start("keyboard");
    change({ dx: dx * amount, dy: dy * amount });
    end("keyboard");
  };

  const onDoubleClick = () => reset("double-click");

  element.addEventListener("pointerdown", onDown);
  element.addEventListener("keydown", onKeyDown);
  element.addEventListener("dblclick", onDoubleClick);

  return {
    start,
    change,
    end,
    cancel,
    reset,
    get state() {
      return state;
    },
    setState(next) {
      if (next === "disabled" && active) teardown();
      state = next;
    },
    dispose() {
      element.removeEventListener("pointerdown", onDown);
      element.removeEventListener("keydown", onKeyDown);
      element.removeEventListener("dblclick", onDoubleClick);
      teardown();
    },
  };
}
