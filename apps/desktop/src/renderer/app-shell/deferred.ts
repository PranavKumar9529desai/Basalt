export function scheduleDeferredPreloads(): void {
  setTimeout(() => {
    void import("../features/settings");
  }, 500);
}
