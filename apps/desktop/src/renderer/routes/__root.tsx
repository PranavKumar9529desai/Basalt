import { useState } from "react";
import { createRootRoute, Outlet } from "@tanstack/react-router";
import { KeybindingListener, KeybindingProvider } from "@workspace/keybindings";
import { TooltipProvider } from "@workspace/ui/components/ui/tooltip";
import { Button } from "@workspace/ui/components/ui/button";
import { resetWorkspaceLayout } from "../shared/session/resetWorkspaceLayout";

/**
 * Last-resort surface for a boot that never produced a workspace.
 *
 * A bare reload is not recovery: when the failure came from the persisted
 * workspace record (a corrupt layout, a bad settings blob), reloading hydrates
 * the same record and fails the same way. Resetting the layout is the one
 * action that breaks that loop without touching the vault.
 */
function BootFailureScreen({ error }: { error: unknown }) {
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const onReset = () => {
    setResetting(true);
    setResetError(null);
    void resetWorkspaceLayout()
      .then(() => window.location.reload())
      .catch((cause: unknown) => {
        setResetting(false);
        setResetError(cause instanceof Error ? cause.message : String(cause));
      });
  };

  return (
    <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] select-none">
      <div className="max-w-md space-y-2 text-center">
        <h1 className="sat-type-title font-semibold">Workspace failed to load</h1>
        <p className="sat-type-compact text-[var(--sat-text-muted)] font-mono">
          {error instanceof Error ? error.message : String(error)}
        </p>
        {resetError ? (
          <p className="sat-type-compact text-[var(--sat-state-danger)] font-mono">
            Reset failed: {resetError}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => window.location.reload()}
          className="sat-type-compact"
        >
          Reload Basalt
        </Button>
        <Button
          variant="default"
          size="sm"
          onClick={onReset}
          disabled={resetting}
          className="sat-type-compact"
        >
          {resetting ? "Resetting layout…" : "Reset workspace layout"}
        </Button>
      </div>
    </div>
  );
}

export const Route = createRootRoute({
  component: () => (
    <KeybindingProvider>
      <KeybindingListener />
      <TooltipProvider delay={500}>
        <div className="flex flex-col h-screen bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] overflow-hidden">
          {/* Main workspace area — fills all space */}
          <div className="flex flex-1 min-h-0">
            <Outlet />
          </div>
        </div>
      </TooltipProvider>
    </KeybindingProvider>
  ),
  errorComponent: ({ error }) => <BootFailureScreen error={error} />,
});
