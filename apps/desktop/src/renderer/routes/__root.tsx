import { createRootRoute, Outlet } from "@tanstack/react-router";
import { KeybindingListener, KeybindingProvider } from "@workspace/keybindings";
import { TooltipProvider } from "@workspace/ui/components/ui/tooltip";
import { Button } from "@workspace/ui/components/ui/button";
export const Route = createRootRoute({
  component: () => (
    <KeybindingProvider>
      <KeybindingListener />
      <TooltipProvider>
        <div className="flex flex-col h-screen bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] overflow-hidden">
          {/* Main workspace area — fills all space */}
          <div className="flex flex-1 min-h-0">
            <Outlet />
          </div>
        </div>
      </TooltipProvider>
    </KeybindingProvider>
  ),
  errorComponent: ({ error }) => (
    <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] select-none">
      <div className="max-w-md space-y-2 text-center">
        <h1 className="sat-type-title font-semibold">Workspace failed to load</h1>
        <p className="sat-type-compact text-[var(--sat-text-muted)] font-mono">
          {error instanceof Error ? error.message : String(error)}
        </p>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={() => window.location.reload()}
        className="sat-type-compact"
      >
        Reload Basalt
      </Button>
    </div>
  ),
});
