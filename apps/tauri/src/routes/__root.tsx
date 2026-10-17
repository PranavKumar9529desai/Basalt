import { lazy, Suspense } from "react";
import { createRootRoute, Outlet } from "@tanstack/react-router";
import { KeybindingListener, KeybindingProvider } from "@workspace/keybindings";
import { TooltipProvider } from "@workspace/ui/components/ui/tooltip";

const CommandPalette = lazy(() =>
  import("../features/editor/components/CommandPalette").then((m) => ({
    default: m.CommandPalette,
  })),
);
export const Route = createRootRoute({
  component: () => (
    <KeybindingProvider>
      <KeybindingListener />
      <TooltipProvider>
        <div className="flex flex-col h-screen bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] overflow-hidden">
          <Suspense fallback={null}>
            <CommandPalette />
          </Suspense>
          {/* Main workspace area — fills all space */}
          <div className="flex flex-1 min-h-0">
            <Outlet />
          </div>
        </div>
      </TooltipProvider>
    </KeybindingProvider>
  ),
});
