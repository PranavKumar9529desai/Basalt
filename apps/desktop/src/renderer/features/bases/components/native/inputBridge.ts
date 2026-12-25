import type { DisposableStore } from "@workspace/utils/pure";

/**
 * Mirrors DOM `change` events into the same state transition as the vanilla
 * input primitive's `input` callback. Browser typing fires `input`; programmatic
 * change dispatches fire only `change`, so both routes converge here without
 * double-notifying.
 */
export function bindInputChangeFallback(
  inputEl: HTMLInputElement,
  getCurrent: () => string,
  apply: (next: string) => void,
  store: DisposableStore,
): void {
  store.addEventListener(inputEl, "change", () => {
    const next = inputEl.value;
    if (next === getCurrent()) return;
    apply(next);
  });
}
