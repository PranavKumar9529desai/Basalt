/** Run `callback` after the browser has painted the current frame. */
export function afterPaint(callback: () => void): void {
  if (typeof requestAnimationFrame !== "function") {
    setTimeout(callback, 0);
    return;
  }
  requestAnimationFrame(() => {
    requestAnimationFrame(callback);
  });
}
