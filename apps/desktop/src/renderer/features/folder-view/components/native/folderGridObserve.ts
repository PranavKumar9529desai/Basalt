import type { Virtualizer } from "@tanstack/virtual-core";

export function createContainerRectObserver(
  defaults: { width: number; height: number },
  onWidth?: (width: number) => void,
) {
  return (
    instance: Virtualizer<HTMLDivElement, Element>,
    cb: (rect: { width: number; height: number }) => void,
  ) => {
    const el = instance.scrollElement;
    if (!el) return undefined;
    const emit = (width: number, height: number) => {
      onWidth?.(width);
      if (width <= 0 && height <= 0) {
        cb({ width: defaults.width, height: defaults.height });
        return;
      }
      cb({
        width: Math.round(width || defaults.width),
        height: Math.round(height || defaults.height),
      });
    };
    const initial = el.getBoundingClientRect();
    emit(initial.width || el.clientWidth, initial.height || el.clientHeight);
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      emit(box?.width ?? el.clientWidth, box?.height ?? el.clientHeight);
    });
    observer.observe(el);
    return () => observer.disconnect();
  };
}
