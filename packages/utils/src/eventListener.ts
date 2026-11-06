import { useEffect, useEffectEvent } from "react";

/** Options for {@link useEventListener}. */
export interface EventListenerOptions {
  /** Attach only while true. Defaults to true. */
  enabled?: boolean;
  capture?: boolean;
  passive?: boolean;
}

/**
 * Subscribes a DOM listener for the lifetime of the component, with a handler
 * that always reads the latest committed props/state without resubscribing.
 *
 * Why this exists: an inline handler passed to `addEventListener` inside
 * `useEffect` forces the effect to tear down and re-attach on every render where
 * the closure changes, which is the common cause of dropped events and listener
 * churn in this codebase. `useEffectEvent` (React 19.2) gives the handler the
 * latest values, so the subscription only changes when its *target* changes.
 *
 * Not for keyboard shortcuts — those belong to `@workspace/keybindings`
 * (`useKeybindingScope`), which owns scope precedence. Not for popovers,
 * dropdowns, or dialogs — those are `@workspace/ui` primitives whose dismissal
 * is handled by Base UI.
 *
 * @example
 * useEventListener<KeyboardEvent>(window, "keydown", (e) => {
 *   if (e.key === "Escape") close();
 * });
 */
export function useEventListener<E extends Event = Event>(
  target: EventTarget | null | undefined,
  type: string,
  handler: (event: E) => void,
  options: EventListenerOptions = {},
): void {
  const { enabled = true, capture = false, passive = false } = options;

  // An Effect Event always sees the latest render's values, so the listener
  // below is attached once per (target, type, capture, passive) rather than
  // once per render.
  const onEvent = useEffectEvent(handler);

  useEffect(() => {
    if (!enabled || !target) return;

    const listener = (event: Event) => onEvent(event as E);
    target.addEventListener(type, listener, { capture, passive });
    return () => target.removeEventListener(type, listener, { capture });
  }, [target, type, enabled, capture, passive]);
}
