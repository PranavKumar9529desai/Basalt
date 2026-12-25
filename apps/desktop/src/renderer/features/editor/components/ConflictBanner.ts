import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";

export interface ConflictBannerOptions {
  onKeepMine: () => void;
  onDiscard: () => void;
  onSaveConflictCopy: () => void;
}

export interface ConflictBannerHandle {
  readonly element: HTMLDivElement;
  destroy(): void;
}

const BASE_BUTTON_CLASS =
  "inline-flex h-6 shrink-0 items-center justify-center rounded-[var(--sat-radius-md)] border px-2 sat-type-compact font-medium transition-colors";

/**
 * Imperative conflict banner rendered when the open file changed on disk while
 * the tab had unsaved edits. Uses vanilla UI SDK buttons so actions stay
 * agent-legible without React.
 */
export function mountConflictBanner(
  options: ConflictBannerOptions,
): ConflictBannerHandle {
  const root = document.createElement("div");
  root.setAttribute("role", "alert");
  root.setAttribute("data-basalt-conflict-banner", "true");
  root.className =
    "flex items-center gap-3 px-3 py-2 bg-[color-mix(in_oklch,var(--sat-state-danger) 18%,transparent)] border-b border-[var(--sat-state-danger)] sat-type-body text-[var(--sat-text-primary)] shrink-0";

  const message = document.createElement("span");
  message.className = "flex-1 sat-type-compact leading-snug";
  message.textContent =
    "File changed externally. Keep your edits, save a conflict copy, or discard?";

  const makeButton = (
    label: string,
    className: string,
    onClick: () => void,
  ): VanillaControl<VanillaButtonOptions> => {
    const control = mountVanillaButton({
      type: "button",
      className: `${BASE_BUTTON_CLASS} ${className}`,
      onClick,
    });
    control.element.textContent = label;
    return control;
  };

  const keepMineBtn = makeButton(
    "Keep mine",
    "bg-[var(--sat-state-danger)] text-[var(--sat-text-inverse)] hover:opacity-90 border-transparent",
    () => options.onKeepMine(),
  );
  const saveCopyBtn = makeButton(
    "Save conflict copy",
    "bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] hover:bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]",
    () => options.onSaveConflictCopy(),
  );
  const discardBtn = makeButton(
    "Discard",
    "bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] hover:bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]",
    () => options.onDiscard(),
  );

  root.append(message, keepMineBtn.element, saveCopyBtn.element, discardBtn.element);

  let destroyed = false;
  return {
    element: root,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      keepMineBtn.destroy();
      saveCopyBtn.destroy();
      discardBtn.destroy();
      root.remove();
    },
  };
}
