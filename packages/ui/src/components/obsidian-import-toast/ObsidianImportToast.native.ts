import { cn } from "../../lib/utils";
import {
  mountVanillaButton,
  mountVanillaCheckbox,
  type VanillaButtonOptions,
  type VanillaCheckbox,
  type VanillaControl,
} from "../ui/vanilla-primitive";

export interface ObsidianImportToastOptions {
  appSettings: number;
  vaultSettings: number;
  conflicts: number;
  readyKeys: readonly string[];
  conflictKeys: readonly string[];
  dontAskAgain: boolean;
  busy?: boolean;
  error?: string | null;
  onDontAskAgainChange: (checked: boolean) => void;
  onApply: () => void;
  onNotNow: () => void;
  className?: string;
}

export interface ObsidianImportToastHandle {
  update(next: Partial<ObsidianImportToastOptions>): void;
  destroy(): void;
}

/**
 * Native Obsidian settings-import prompt (ADR-0151): presentational toast
 * over vanilla checkbox and button primitives; persistence/import stays in
 * the onboarding controller.
 */
export function mountObsidianImportToast(
  host: HTMLElement,
  initial: ObsidianImportToastOptions,
): ObsidianImportToastHandle {
  let current: ObsidianImportToastOptions = {
    ...initial,
    readyKeys: [...initial.readyKeys],
    conflictKeys: [...initial.conflictKeys],
  };
  let destroyed = false;

  const titleEl = document.createElement("div");
  titleEl.className =
    "sat-type-body font-semibold text-[var(--sat-text-primary)]";
  titleEl.textContent = "Import Obsidian settings?";

  const summaryEl = document.createElement("p");
  summaryEl.className =
    "mt-1 sat-type-compact leading-relaxed text-[var(--sat-text-muted)]";

  const countsEl = document.createElement("p");
  countsEl.className = "mt-1 sat-type-label text-[var(--sat-text-muted)]";

  const readyEl = document.createElement("p");
  readyEl.className =
    "mt-2 sat-type-label leading-relaxed text-[var(--sat-text-secondary)]";

  const conflictEl = document.createElement("p");
  conflictEl.className =
    "mt-1 sat-type-label leading-relaxed text-[var(--sat-text-muted)]";

  const labelEl = document.createElement("label");
  labelEl.htmlFor = "obsidian-import-dont-ask-again";
  labelEl.className =
    "mt-3 flex cursor-pointer items-center gap-2 sat-type-compact font-normal text-[var(--sat-text-secondary)]";
  const checkbox: VanillaCheckbox = mountVanillaCheckbox({
    id: "obsidian-import-dont-ask-again",
    ariaLabel: "Don’t ask again for this vault",
    checked: initial.dontAskAgain,
    onCheckedChange: (checked) => {
      const next = checked === true;
      checkbox.update({ checked: next });
      current.onDontAskAgainChange(next);
    },
  });
  labelEl.append(
    checkbox.element,
    document.createTextNode("Don’t ask again for this vault"),
  );
  const onLabelClick = (event: MouseEvent): void => {
    const target = event.target;
    if (target instanceof Node && checkbox.element.contains(target)) return;
    if (target === checkbox.element) return;
    event.preventDefault();
    checkbox.element.click();
  };
  labelEl.addEventListener("click", onLabelClick);

  const errorEl = document.createElement("p");
  errorEl.className =
    "mt-2 sat-type-compact text-[var(--sat-state-danger)]";
  errorEl.hidden = true;
  readyEl.hidden = true;
  conflictEl.hidden = true;

  const footer = document.createElement("div");
  footer.className = "mt-3 flex justify-end gap-2";
  const notNowButton: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className:
      "inline-flex h-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent px-2.5 sat-type-body text-[var(--sat-text-secondary)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] disabled:pointer-events-none disabled:opacity-50",
    onClick: () => current.onNotNow(),
  });
  notNowButton.element.textContent = "Not now";
  const applyButton: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className:
      "inline-flex h-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-[var(--sat-accent-fill)] px-2.5 sat-type-body text-[var(--sat-text-on-accent)] hover:brightness-110 disabled:pointer-events-none disabled:opacity-50",
    onClick: () => current.onApply(),
  });
  footer.append(notNowButton.element, applyButton.element);

  host.replaceChildren(
    titleEl,
    summaryEl,
    countsEl,
    readyEl,
    conflictEl,
    labelEl,
    errorEl,
    footer,
  );

  const render = (): void => {
    if (destroyed) return;
    host.setAttribute("aria-live", "polite");
    host.className = cn(
      "fixed top-4 right-4 z-50 pointer-events-auto w-96 max-w-[calc(100vw-2rem)]",
      "rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-4 shadow-[var(--sat-shadow-lg)]",
      "animate-in fade-in slide-in-from-top-2 duration-300",
      current.className,
    );
    const appSettings = current.appSettings;
    const vaultSettings = current.vaultSettings;
    const conflicts = current.conflicts;
    const busy = current.busy === true;
    const total = appSettings + vaultSettings;
    summaryEl.textContent = `Basalt found ${total} setting${total === 1 ? "" : "s"} it can apply${
      conflicts > 0
        ? `; ${conflicts} existing setting${conflicts === 1 ? "" : "s"} will be kept`
        : ""
    }.`;
    countsEl.textContent = `${appSettings} app-wide · ${vaultSettings} for this vault`;
    if (current.readyKeys.length > 0) {
      readyEl.textContent = `Will apply: ${current.readyKeys.join(", ")}`;
      readyEl.hidden = false;
    } else {
      readyEl.textContent = "";
      readyEl.hidden = true;
    }
    if (current.conflictKeys.length > 0) {
      conflictEl.textContent = `Keeps yours: ${current.conflictKeys.join(", ")}`;
      conflictEl.hidden = false;
    } else {
      conflictEl.textContent = "";
      conflictEl.hidden = true;
    }
    checkbox.update({
      checked: current.dontAskAgain,
      disabled: busy,
    });
    if (current.error) {
      errorEl.textContent = current.error;
      errorEl.hidden = false;
    } else {
      errorEl.textContent = "";
      errorEl.hidden = true;
    }
    notNowButton.update({ disabled: busy });
    applyButton.update({ disabled: busy });
    applyButton.element.textContent = busy ? "Applying…" : "Apply settings";
  };

  render();

  return {
    update(next) {
      if (destroyed) return;
      current = {
        ...current,
        ...next,
        readyKeys: next.readyKeys
          ? [...next.readyKeys]
          : current.readyKeys,
        conflictKeys: next.conflictKeys
          ? [...next.conflictKeys]
          : current.conflictKeys,
      };
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      labelEl.removeEventListener("click", onLabelClick);
      checkbox.destroy();
      notNowButton.destroy();
      applyButton.destroy();
      host.replaceChildren();
    },
  };
}
