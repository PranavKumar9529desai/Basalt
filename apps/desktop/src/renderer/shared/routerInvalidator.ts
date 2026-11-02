type InvalidateHandler = () => Promise<void> | void;

let handler: InvalidateHandler | null = null;
let initialMountComplete = false;

export function registerRouterInvalidator(fn: InvalidateHandler): void {
  handler = fn;
}

export function invalidateRouter(): Promise<void> | void {
  return handler?.();
}

/** Called once on the first workspace layout commit to enable background transitions. */
export function markInitialMountComplete(): void {
  initialMountComplete = true;
}

export function isInitialMountComplete(): boolean {
  return initialMountComplete;
}
