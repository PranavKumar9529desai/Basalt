import { Button } from "@workspace/ui/components/ui/button";
import { CheckboxIndicator, CheckboxRoot } from "@workspace/ui/components/ui/checkbox";
import { Label } from "@workspace/ui/components/ui/label";
import { cn } from "@workspace/ui/lib/utils";

export interface ObsidianImportToastProps {
  appSettings: number;
  vaultSettings: number;
  conflicts: number;
  readyKeys: string[];
  conflictKeys: string[];
  dontAskAgain: boolean;
  busy?: boolean;
  error?: string | null;
  onDontAskAgainChange: (checked: boolean) => void;
  onApply: () => void;
  onNotNow: () => void;
  className?: string;
}

/** Presentational onboarding prompt; all persistence and import logic is in the app feature. */
export function ObsidianImportToast({
  appSettings,
  vaultSettings,
  conflicts,
  readyKeys,
  conflictKeys,
  dontAskAgain,
  busy = false,
  error,
  onDontAskAgainChange,
  onApply,
  onNotNow,
  className,
}: ObsidianImportToastProps) {
  const total = appSettings + vaultSettings;

  return (
    <output
      aria-live="polite"
      className={cn(
        "fixed top-4 right-4 z-50 pointer-events-auto w-96 max-w-[calc(100vw-2rem)]",
        "rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-4 shadow-xl",
        "animate-in fade-in slide-in-from-top-2 duration-300",
        className,
      )}
    >
      <div className="sat-type-body font-semibold text-[var(--sat-text-primary)]">
        Import Obsidian settings?
      </div>
      <p className="mt-1 sat-type-compact leading-relaxed text-[var(--sat-text-muted)]">
        Basalt found {total} setting{total === 1 ? "" : "s"} it can apply
        {conflicts > 0 ? `; ${conflicts} existing setting${conflicts === 1 ? "" : "s"} will be kept` : ""}.
      </p>
      <p className="mt-1 sat-type-label text-[var(--sat-text-muted)]">
        {appSettings} app-wide · {vaultSettings} for this vault
      </p>
      {readyKeys.length > 0 ? (
        <p className="mt-2 sat-type-label leading-relaxed text-[var(--sat-text-secondary)]">
          Will apply: {readyKeys.join(", ")}
        </p>
      ) : null}
      {conflictKeys.length > 0 ? (
        <p className="mt-1 sat-type-label leading-relaxed text-[var(--sat-text-muted)]">
          Keeps yours: {conflictKeys.join(", ")}
        </p>
      ) : null}

      <Label
        htmlFor="obsidian-import-dont-ask-again"
        className="mt-3 flex cursor-pointer items-center gap-2 sat-type-compact font-normal text-[var(--sat-text-secondary)]"
      >
        <CheckboxRoot
          id="obsidian-import-dont-ask-again"
          checked={dontAskAgain}
          disabled={busy}
          onCheckedChange={(checked: boolean) => onDontAskAgainChange(checked)}
        >
          <CheckboxIndicator />
        </CheckboxRoot>
        Don’t ask again for this vault
      </Label>

      {error ? (
        <p className="mt-2 sat-type-compact text-[var(--sat-state-danger)]">{error}</p>
      ) : null}

      <div className="mt-3 flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onNotNow}>
          Not now
        </Button>
        <Button type="button" variant="default" size="sm" disabled={busy} onClick={onApply}>
          {busy ? "Applying…" : "Apply settings"}
        </Button>
      </div>
    </output>
  );
}
