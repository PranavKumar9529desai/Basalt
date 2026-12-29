import { isEditableTarget } from "@workspace/utils";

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
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("basalt:save-active", onSaveEvent);
  return () => {
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("basalt:save-active", onSaveEvent);
  };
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
