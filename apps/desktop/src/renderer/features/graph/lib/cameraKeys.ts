//! Held-key camera state (Obsidian's `keyboardActions`). The graph camera is
//! integrated per frame, so keys record intent instead of moving the view on
//! each keydown: a tap pans/zooms one frame's worth, a hold ramps up, and key
//! repeat never adds a second, unsmoothed jump on top.

export interface CameraKeys {
  zoomIn: boolean;
  zoomOut: boolean;
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  /** Shift held: Obsidian's fast multiplier (3x pan speed, 3% vs 10% zoom). */
  fast: boolean;
}

const KEY_FIELDS: Record<string, keyof CameraKeys | undefined> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  "+": "zoomIn",
  "=": "zoomIn",
  "-": "zoomOut",
};

export function createCameraKeys(): CameraKeys {
  return {
    zoomIn: false,
    zoomOut: false,
    up: false,
    down: false,
    left: false,
    right: false,
    fast: false,
  };
}

/**
 * Record a key transition. Returns true when the key belongs to the camera, so
 * the caller can `preventDefault` (arrow keys would otherwise scroll the shell)
 * without swallowing unrelated shortcuts.
 */
export function applyCameraKey(
  keys: CameraKeys,
  event: { key: string; shiftKey: boolean },
  down: boolean,
): boolean {
  if (event.key === "Shift") {
    keys.fast = down;
    return false;
  }
  const field = KEY_FIELDS[event.key];
  if (!field) return false;
  keys[field] = down;
  keys.fast = event.shiftKey;
  return true;
}

/** Release every key (window blur: keyup lands nowhere while unfocused). */
export function clearCameraKeys(keys: CameraKeys): void {
  keys.zoomIn = false;
  keys.zoomOut = false;
  keys.up = false;
  keys.down = false;
  keys.left = false;
  keys.right = false;
  keys.fast = false;
}

/** True when the event belongs to an editor field and the graph must ignore it. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target.isContentEditable ||
    !!target.closest(".cm-editor") ||
    !!target.closest("[contenteditable='true']")
  );
}
