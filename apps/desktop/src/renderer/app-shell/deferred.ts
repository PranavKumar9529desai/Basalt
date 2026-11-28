let preloaded = false;

export function scheduleDeferredPreloads(): void {
  if (preloaded) return;
  preloaded = true;

  setTimeout(() => {
    void import("../features/settings/lib/registrations");
  }, 500);
}
