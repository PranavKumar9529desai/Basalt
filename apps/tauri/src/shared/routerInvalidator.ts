type InvalidateHandler = () => Promise<void> | void;

let handler: InvalidateHandler | null = null;

export function registerRouterInvalidator(fn: InvalidateHandler): void {
  handler = fn;
}

export function invalidateRouter(): Promise<void> | void {
  return handler?.();
}
