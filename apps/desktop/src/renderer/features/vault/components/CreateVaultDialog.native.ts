/**
 * Native imperative "Create New Vault" dialog (ADR-0151): vault-name
 * validation, parent location picker, destination preview, and inline submit
 * errors without React.
 */
import {
  mountVanillaButton,
  mountVanillaDialog,
  mountVanillaInput,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaDialog,
  type VanillaInputOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  DIALOG_CONTENT_CLASS,
  DIALOG_OVERLAY_CLASS,
} from "@workspace/ui/lib/dialogClasses";
import { cn } from "@workspace/ui/lib/utils";

import { validateVaultName } from "../lib/vaultValidation";

export interface CreateVaultDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (parentPath: string, name: string) => Promise<boolean | void>;
  onPickParent?: () => Promise<string | null>;
  getDefaultParent?: () => Promise<string | null>;
  defaultParentPath?: string | null;
}

export interface CreateVaultDialogHandle {
  update(next: Partial<CreateVaultDialogProps>): void;
  destroy(): void;
}

const CONTENT_CLASS = cn(
  DIALOG_CONTENT_CLASS,
  "sm:max-w-[480px] bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] p-6",
);

const INPUT_CLASS =
  "h-8 w-full min-w-0 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 py-1 sat-type-body text-[var(--sat-text-primary)] outline-hidden placeholder:text-[var(--sat-text-muted)] focus-visible:border-[var(--sat-accent-primary)]";

const GHOST_BUTTON_CLASS =
  "inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] px-3 sat-type-compact font-medium text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] disabled:opacity-50 disabled:pointer-events-none";

const PRIMARY_BUTTON_CLASS =
  "inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] bg-[var(--sat-accent-fill)] px-3 sat-type-compact font-medium text-[var(--sat-text-inverse)] hover:bg-[var(--sat-accent-strong)] disabled:opacity-50 disabled:pointer-events-none";

export function mountCreateVaultDialog(
  initial: CreateVaultDialogProps,
): CreateVaultDialogHandle {
  let current: CreateVaultDialogProps = { ...initial };
  let destroyed = false;
  let open = false;
  let submitting = false;
  let name = "";
  let parentPath = current.defaultParentPath ?? "";
  let actionError: string | null = null;
  let errorDismissed = false;

  let nameInput: VanillaControl<VanillaInputOptions> | null = null;
  let locationInput: VanillaControl<VanillaInputOptions> | null = null;
  let browseButton: VanillaControl<VanillaButtonOptions> | null = null;
  let cancelButton: VanillaControl<VanillaButtonOptions> | null = null;
  let createButton: VanillaControl<VanillaButtonOptions> | null = null;
  let destinationBox: HTMLDivElement | null = null;
  let destinationEl: HTMLSpanElement | null = null;
  let errorEl: HTMLDivElement | null = null;
  let errorTextEl: HTMLDivElement | null = null;
  let formEl: HTMLFormElement | null = null;

  const trimmedName = () => name.trim();
  const trimmedParent = () => parentPath.trim();
  const validationError = () => validateVaultName(trimmedName());

  const destinationPath = (): string => {
    const parent = trimmedParent();
    const vault = trimmedName();
    const isWindows = parent.includes("\\") || /^[a-zA-Z]:/.test(parent);
    const sep = isWindows ? "\\" : "/";
    const cleanParent = parent.replace(/[\\/]+$/, "");
    if (cleanParent && vault) return `${cleanParent}${sep}${vault}`;
    if (cleanParent) return `${cleanParent}${sep}…`;
    return "";
  };

  const activeError = (): string | null =>
    (!errorDismissed ? actionError : null) ?? validationError();

  const render = (): void => {
    if (destroyed) return;
    if (locationInput) {
      locationInput.update({ value: parentPath });
      locationInput.setAttributes({ value: parentPath });
    }
    listUpdateDisabled();
    const dest = destinationPath();
    if (destinationBox && destinationEl) {
      destinationEl.textContent = dest;
      destinationBox.hidden = dest.length === 0;
    }
    const err = activeError();
    if (errorEl && errorTextEl) {
      errorTextEl.textContent = err ?? "";
      errorEl.hidden = err === null;
    }
    if (createButton) {
      createButton.element.textContent = submitting ? "Creating…" : "Create Vault";
    }
  };

  const listUpdateDisabled = (): void => {
    const disabled =
      submitting ||
      trimmedName().length === 0 ||
      trimmedParent().length === 0 ||
      validationError() !== null;
    createButton?.update({ disabled });
    cancelButton?.update({ disabled: submitting });
    browseButton?.update({ disabled: submitting });
  };

  const submit = async (): Promise<void> => {
    if (submitting) return;
    const formName = trimmedName();
    const formParent = trimmedParent();
    if (!formName) {
      actionError = "Please enter a vault name";
      errorDismissed = false;
      render();
      return;
    }
    const valErr = validateVaultName(formName);
    if (valErr) {
      actionError = valErr;
      errorDismissed = false;
      render();
      return;
    }
    if (!formParent) {
      actionError = "Please choose a location for your vault";
      errorDismissed = false;
      render();
      return;
    }
    submitting = true;
    actionError = null;
    errorDismissed = false;
    render();
    try {
      await current.onSubmit(formParent, formName);
      submitting = false;
      current.onOpenChange(false);
    } catch (err) {
      submitting = false;
      actionError = err instanceof Error ? err.message : String(err);
      errorDismissed = false;
      render();
    }
  };

  const handleBrowse = async (): Promise<void> => {
    if (!current.onPickParent) return;
    try {
      const chosen = await current.onPickParent();
      if (chosen) {
        parentPath = chosen;
        errorDismissed = true;
        render();
      }
    } catch (err) {
      console.error("[CreateVaultDialog] browse failed:", err);
    }
  };

  let dialog!: VanillaDialog;
  dialog = mountVanillaDialog({
    open: false,
    modal: true,
    className: CONTENT_CLASS,
    overlayClassName: DIALOG_OVERLAY_CLASS,
    contentAttributes: { "aria-label": "Create New Vault" },
    onOpenChange: (nextOpen) => {
      if (destroyed) return;
      if (!nextOpen) current.onOpenChange(false);
    },
    onContentChange: (content) => {
      if (!content) {
        nameInput?.destroy();
        nameInput = null;
        locationInput?.destroy();
        locationInput = null;
        browseButton?.destroy();
        browseButton = null;
        cancelButton?.destroy();
        cancelButton = null;
        createButton?.destroy();
        createButton = null;
        destinationBox = null;
        destinationEl = null;
        errorEl = null;
        errorTextEl = null;
        formEl = null;
        return;
      }
      content.replaceChildren();
      const wrap = document.createElement("div");
      wrap.className = "flex flex-col gap-4";

      const header = document.createElement("div");
      header.className = "flex flex-col gap-1.5";
      const title = document.createElement("h2");
      title.setAttribute("data-slot", "dialog-title");
      title.className =
        "sat-type-title font-semibold text-[var(--sat-text-primary)]";
      title.textContent = "Create New Vault";
      const description = document.createElement("p");
      description.className =
        "sat-type-compact text-[var(--sat-text-muted)]";
      description.textContent =
        "Initialize a new local Markdown workspace folder with instant indexing.";
      header.append(title, description);

      formEl = document.createElement("form");
      formEl.className = "mt-2 flex flex-col gap-4";
      formEl.noValidate = true;
      formEl.addEventListener("submit", (event) => {
        event.preventDefault();
        void submit();
      });

      const nameField = document.createElement("div");
      nameField.className = "flex flex-col gap-1.5";
      const nameLabel = document.createElement("label");
      nameLabel.htmlFor = "vault-name-input";
      nameLabel.className = "sat-type-compact font-medium";
      nameLabel.textContent = "Vault Name";
      nameInput = mountVanillaInput({
        id: "vault-name-input",
        ariaLabel: "Vault Name",
        value: name,
        className: INPUT_CLASS,
        attributes: {
          id: "vault-name-input",
          name: "name",
          placeholder: "e.g. Personal Notes",
        },
        onValueChange: (value) => {
          name = value;
          errorDismissed = true;
          render();
        },
      });
      nameInput.element.addEventListener("input", () => {
        name = (nameInput!.element as HTMLInputElement).value;
        errorDismissed = true;
        render();
      });
      nameField.append(nameLabel, nameInput.element);

      const locationField = document.createElement("div");
      locationField.className = "flex flex-col gap-1.5";
      const locationLabel = document.createElement("label");
      locationLabel.htmlFor = "vault-location-input";
      locationLabel.className = "sat-type-compact font-medium";
      locationLabel.textContent = "Location";
      const locationRow = document.createElement("div");
      locationRow.className = "flex gap-2";
      locationInput = mountVanillaInput({
        id: "vault-location-input",
        ariaLabel: "Location",
        value: parentPath,
        readOnly: true,
        className: `${INPUT_CLASS} flex-1 font-mono sat-type-compact select-all`,
        attributes: {
          id: "vault-location-input",
          name: "parentPath",
          placeholder: "Choose parent directory…",
          readonly: "",
        },
      });
      locationRow.appendChild(locationInput.element);
      if (current.onPickParent) {
        browseButton = mountVanillaButton({
          type: "button",
          ariaLabel: "Browse…",
          className:
            "inline-flex h-8 shrink-0 items-center justify-center rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-transparent px-3 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
          onClick: () => void handleBrowse(),
        });
        browseButton.element.textContent = "Browse…";
        locationRow.appendChild(browseButton.element);
      }
      locationField.append(locationLabel, locationRow);

      destinationBox = document.createElement("div");
      destinationBox.className =
        "flex flex-col gap-1 rounded-lg border border-[var(--sat-layout-border)]/60 bg-[var(--sat-surface-1)] p-3";
      const destLabel = document.createElement("span");
      destLabel.className =
        "font-mono sat-type-micro uppercase tracking-wider text-[var(--sat-text-muted)]";
      destLabel.textContent = "Vault Destination";
      destinationEl = document.createElement("span");
      destinationEl.className =
        "break-all font-mono sat-type-compact text-[var(--sat-accent-primary)] select-all";
      destinationBox.append(destLabel, destinationEl);

      errorEl = document.createElement("div");
      errorEl.setAttribute("role", "alert");
      errorEl.className =
        "rounded border border-[var(--sat-state-danger)]/30 bg-[var(--sat-state-danger)]/10 p-2.5 sat-type-compact text-[var(--sat-state-danger)]";
      errorEl.hidden = true;
      errorTextEl = document.createElement("div");
      errorEl.appendChild(errorTextEl);

      const footer = document.createElement("div");
      footer.className = "mt-2 flex justify-end gap-2";
      cancelButton = mountVanillaButton({
        type: "button",
        ariaLabel: "Cancel",
        className: GHOST_BUTTON_CLASS,
        onClick: () => current.onOpenChange(false),
      });
      cancelButton.element.textContent = "Cancel";
      createButton = mountVanillaButton({
        type: "submit",
        ariaLabel: "Create Vault",
        className: PRIMARY_BUTTON_CLASS,
        onClick: () => void submit(),
      });
      createButton.element.textContent = "Create Vault";
      footer.append(cancelButton.element, createButton.element);

      formEl.append(nameField, locationField, destinationBox, errorEl, footer);
      wrap.append(header, formEl);
      content.appendChild(wrap);
      render();
    },
  });

  const syncOpen = (): void => {
    if (destroyed) return;
    const nextOpen = current.open;
    if (nextOpen === open) return;
    open = nextOpen;
    if (nextOpen) {
      name = "";
      actionError = null;
      errorDismissed = true;
      submitting = false;
      if (current.defaultParentPath) parentPath = current.defaultParentPath;
      dialog.setOpen(true);
      render();
      refreshDefaultParent();
    } else {
      submitting = false;
      dialog.setOpen(false);
    }
  };

  const refreshDefaultParent = (): void => {
    if (!open || parentPath || !current.getDefaultParent) return;
    const getDefault = current.getDefaultParent;
    void getDefault().then((def) => {
      if (destroyed || !open || parentPath || !def) return;
      parentPath = def;
      render();
    });
  };

  syncOpen();

  return {
    update(next) {
      if (destroyed) return;
      const previousOpen = current.open;
      current = { ...current, ...next };
      if (
        next.defaultParentPath !== undefined &&
        next.defaultParentPath !== null &&
        !parentPath
      ) {
        parentPath = next.defaultParentPath;
      }
      if (next.open !== undefined && next.open !== previousOpen) {
        if (next.open) {
          name = "";
          actionError = null;
          errorDismissed = true;
          submitting = false;
          if (current.defaultParentPath) parentPath = current.defaultParentPath;
        }
        syncOpen();
        if (next.open) refreshDefaultParent();
      }
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      dialog.destroy();
      nameInput?.destroy();
      locationInput?.destroy();
      browseButton?.destroy();
      cancelButton?.destroy();
      createButton?.destroy();
    },
  };
}
