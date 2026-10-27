import { useVaultSwitchStore } from "../shared/session";

export function VaultTransitionOverlay() {
  const isSwitching = useVaultSwitchStore((s) => s.isSwitching);

  if (!isSwitching) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--sat-surface-1)]/80 backdrop-blur-sm select-none pointer-events-auto transition-opacity duration-150 animate-in fade-in"
      aria-live="polite"
      aria-busy="true"
      aria-label="Changing vault"
    >
      <span className="text-sm text-[var(--sat-text-muted)] tracking-wide animate-pulse">
        Changing vault…
      </span>
    </div>
  );
}
