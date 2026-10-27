import { useVaultSwitchStore } from "../shared/session/vaultSwitch";
import { basename } from "@workspace/ui";

export function VaultTransitionOverlay() {
  const isSwitching = useVaultSwitchStore((s) => s.isSwitching);
  const targetVaultPath = useVaultSwitchStore((s) => s.targetVaultPath);
  const statusMessage = useVaultSwitchStore((s) => s.statusMessage);

  if (!isSwitching) return null;

  const vaultName = targetVaultPath ? basename(targetVaultPath) : "Vault";

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[var(--sat-surface-1)]/80 backdrop-blur-md select-none pointer-events-auto transition-opacity duration-150 animate-in fade-in"
      aria-live="polite"
      aria-busy="true"
      aria-label="Switching vault"
    >
      <div className="flex flex-col items-center gap-4 max-w-sm px-6 py-8 rounded-xl bg-[var(--sat-surface-2)] border border-[var(--sat-layout-border)] shadow-2xl text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-[var(--sat-surface-3)] text-[var(--sat-accent-primary)] border border-[var(--sat-layout-border)] shadow-sm animate-pulse">
          <svg
            className="h-6 w-6"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z" />
          </svg>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium text-[var(--sat-text-primary)]">
            Opening &ldquo;{vaultName}&rdquo;…
          </span>
          <span className="text-xs text-[var(--sat-text-muted)] min-h-[1rem]">
            {statusMessage || "Preparing workspace…"}
          </span>
        </div>
        <div className="w-48 h-1 bg-[var(--sat-surface-3)] rounded-full overflow-hidden">
          <div className="h-full bg-[var(--sat-accent-primary)] rounded-full animate-pulse w-full" />
        </div>
      </div>
    </div>
  );
}
