import { DisposableStore, isEditableTarget } from "@workspace/utils";

export interface CanvasWindowKeyDeps {
  readonly wrapperEl: HTMLElement;
  readonly flush: () => Promise<void>;
  readonly copy: () => void;
  readonly paste: () => Promise<void>;
}

export function attachCanvasWindowKeys(deps: CanvasWindowKeyDeps): () => void {
  if (typeof window === "undefined") return () => {};
  const { wrapperEl } = deps;
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === "s") {
      event.preventDefault();
      event.stopPropagation();
      void deps.flush().catch((error) => {
        console.error("Canvas flush failed", error);
      });
      return;
    }
    if (key !== "c" && key !== "v") return;
    const target = event.target;
    if (target instanceof Node && !wrapperEl.contains(target)) return;
    if (isEditableTarget(target)) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === "c") deps.copy();
    else void deps.paste();
  };
  const onSaveEvent = (): void => {
    void deps.flush().catch((error) => {
      console.error("Canvas save event failed", error);
    });
  };
  const listeners = new DisposableStore();
  listeners.addEventListener(window, "keydown", onKeyDown, true);
  listeners.addEventListener(window, "basalt:save-active", onSaveEvent);
  return () => listeners.dispose();
}

export function observeCanvasSize(
  wrapperEl: HTMLElement,
  onResize: () => void,
): () => void {
  if (typeof ResizeObserver === "undefined") return () => {};
  const observer = new ResizeObserver(() => onResize());
  observer.observe(wrapperEl);
  return () => observer.disconnect();
}
