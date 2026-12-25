import {
  mountVanillaButton,
  mountVanillaDialog,
  mountVanillaInput,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaDialog,
  type VanillaInputOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type { FolderEntryDialogState } from "../../lib/folderSelection";

export interface FolderEntryDialogsOptions {
  onRenameValueChange: (value: string) => void;
  onSubmitRename: () => void;
  onConfirmDelete: () => void;
  onClose: () => void;
}

export interface FolderEntryDialogsHandle {
  update(dialog: FolderEntryDialogState): void;
  destroy(): void;
}

const DIALOG_CONTENT_CLASS =
  "fixed left-1/2 top-1/2 z-50 w-full max-w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-5 shadow-[var(--sat-shadow-lg)] outline-hidden";
const DIALOG_OVERLAY_CLASS = "fixed inset-0 z-40 bg-black/40";
const FIELD_CLASS =
  "h-8 w-full rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2.5 sat-type-compact text-[var(--sat-text-primary)] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]";
const BUTTON_CLASS =
  "inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] px-3 sat-type-compact";
const OUTLINE_BUTTON_CLASS = `${BUTTON_CLASS} border border-[var(--sat-layout-border)] bg-transparent text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]`;
const PRIMARY_BUTTON_CLASS = `${BUTTON_CLASS} bg-[var(--sat-accent-primary)] font-medium text-[var(--sat-text-inverse)] hover:opacity-90 disabled:opacity-50`;
const DANGER_BUTTON_CLASS = `${BUTTON_CLASS} bg-[var(--sat-state-danger)] font-medium text-[var(--sat-surface-1)] hover:opacity-90`;

interface OpenDialogState {
  key: string;
  dialog: VanillaDialog;
  store: DisposableStore;
  titleEl: HTMLElement;
  descEl: HTMLElement;
  root: HTMLDivElement;
  renameInput?: VanillaControl<VanillaInputOptions>;
  renameSubmit?: VanillaControl<VanillaButtonOptions>;
  state: Exclude<FolderEntryDialogState, null>;
}

function keyFor(dialog: Exclude<FolderEntryDialogState, null>): string {
  if (dialog.kind === "rename") return `rename:${dialog.entry.path}`;
  return `confirm:${dialog.paths.join("\u0000")}:${dialog.title}`;
}

/** Native rename and non-empty-folder delete dialogs for folder entries. */
export function mountFolderEntryDialogs(
  options: FolderEntryDialogsOptions,
): FolderEntryDialogsHandle {
  let current: OpenDialogState | null = null;
  let destroyed = false;

  const closeCurrent = (notify: boolean) => {
    const active = current;
    if (!active) return;
    current = null;
    active.dialog.destroy();
    active.store.dispose();
    active.root.remove();
    if (notify && !destroyed) options.onClose();
  };

  const buildRename = (
    state: Extract<FolderEntryDialogState, { kind: "rename" }>,
    root: HTMLDivElement,
    store: DisposableStore,
  ): { titleEl: HTMLElement; descEl: HTMLElement; title: string } => {
    const titleEl = document.createElement("h2");
    titleEl.className =
      "sat-type-title font-medium text-[var(--sat-text-primary)]";
    titleEl.textContent = "Rename";
    const descEl = document.createElement("p");
    descEl.className = "sat-type-compact text-[var(--sat-text-muted)]";
    descEl.textContent = `Enter a new name for “${state.currentName}”.`;

    const form = document.createElement("form");
    form.className = "flex flex-col gap-4";
    const input = mountVanillaInput({
      ariaLabel: "New name",
      value: state.value,
      className: FIELD_CLASS,
      onValueChange: (value) => {
        if (!destroyed) options.onRenameValueChange(value);
      },
    });
    store.add(() => input.destroy());
    input.element.setAttribute("aria-label", "New name");
    const readValue = () => (input.element as HTMLInputElement).value;
    store.addEventListener(input.element, "input", () => {
      if (!destroyed) options.onRenameValueChange(readValue());
    });
    store.addEventListener(input.element, "change", () => {
      if (!destroyed) options.onRenameValueChange(readValue());
    });
    store.addEventListener(input.element, "keydown", (event) => {
      const key = (event as KeyboardEvent).key;
      if (key === "Enter") {
        event.preventDefault();
        if (readValue().trim()) options.onSubmitRename();
      }
    });
    form.appendChild(input.element);

    const footer = document.createElement("div");
    footer.className = "flex items-center justify-end gap-2";
    const cancel = mountVanillaButton({
      type: "button",
      ariaLabel: "Cancel",
      className: OUTLINE_BUTTON_CLASS,
      onClick: () => closeCurrent(true),
    });
    cancel.element.textContent = "Cancel";
    const submit = mountVanillaButton({
      type: "button",
      ariaLabel: "Rename",
      disabled: !state.value.trim(),
      className: PRIMARY_BUTTON_CLASS,
      onClick: () => {
        if (readValue().trim()) options.onSubmitRename();
      },
    });
    submit.element.textContent = "Rename";
    store.add(() => cancel.destroy());
    store.add(() => submit.destroy());
    footer.append(cancel.element, submit.element);
    form.appendChild(footer);
    store.addEventListener(form, "submit", (event) => {
      event.preventDefault();
      if (readValue().trim()) options.onSubmitRename();
    });
    root.append(titleEl, descEl, form);
    const active = current;
    if (active) {
      active.renameInput = input;
      active.renameSubmit = submit;
    }
    return { titleEl, descEl, title: "Rename" };
  };

  const buildDelete = (
    state: Extract<FolderEntryDialogState, { kind: "confirm-delete" }>,
    root: HTMLDivElement,
    store: DisposableStore,
  ): { titleEl: HTMLElement; descEl: HTMLElement; title: string } => {
    const titleEl = document.createElement("h2");
    titleEl.className =
      "sat-type-title font-medium text-[var(--sat-text-primary)]";
    titleEl.textContent = state.title;
    const descEl = document.createElement("p");
    descEl.className = "sat-type-compact text-[var(--sat-text-muted)]";
    descEl.textContent = state.description;

    const footer = document.createElement("div");
    footer.className = "flex items-center justify-end gap-2";
    const cancel = mountVanillaButton({
      type: "button",
      ariaLabel: "Cancel",
      className: OUTLINE_BUTTON_CLASS,
      onClick: () => closeCurrent(true),
    });
    cancel.element.textContent = "Cancel";
    const confirm = mountVanillaButton({
      type: "button",
      ariaLabel: "Delete",
      className: DANGER_BUTTON_CLASS,
      attributes: { "data-agent-confirm": state.description },
      onClick: () => {
        if (!destroyed) options.onConfirmDelete();
      },
    });
    confirm.element.textContent = "Delete";
    store.add(() => cancel.destroy());
    store.add(() => confirm.destroy());
    footer.append(cancel.element, confirm.element);
    root.append(titleEl, descEl, footer);
    return { titleEl, descEl, title: state.title };
  };

  const open = (dialog: Exclude<FolderEntryDialogState, null>, key: string) => {
    const root = document.createElement("div");
    root.className = "flex flex-col gap-4";
    const store = new DisposableStore();
    let titleEl: HTMLElement;
    let descEl: HTMLElement;
    let title: string;
    const active: OpenDialogState = {
      key,
      dialog: null as unknown as VanillaDialog,
      store,
      titleEl: root,
      descEl: root,
      root,
      state: dialog,
    };
    current = active;
    if (dialog.kind === "rename") {
      ({ titleEl, descEl, title } = buildRename(dialog, root, store));
    } else {
      ({ titleEl, descEl, title } = buildDelete(dialog, root, store));
    }
    active.titleEl = titleEl;
    active.descEl = descEl;

    active.dialog = mountVanillaDialog({
      open: true,
      modal: true,
      className: DIALOG_CONTENT_CLASS,
      overlayClassName: DIALOG_OVERLAY_CLASS,
      contentAttributes: {
        "aria-label": title,
        "data-folder-entry-dialog": dialog.kind,
      },
      onOpenChange: (open) => {
        if (!open && current === active) closeCurrent(true);
      },
      onContentChange: (content) => {
        if (!content) return;
        content.replaceChildren(root);
        if (dialog.kind === "rename" && active.renameInput) {
          const input = active.renameInput.element as HTMLInputElement;
          input.focus();
          input.select();
        }
      },
    });
  };

  const syncRename = (
    active: OpenDialogState,
    state: Extract<FolderEntryDialogState, { kind: "rename" }>,
  ) => {
    active.state = state;
    active.descEl.textContent = `Enter a new name for “${state.currentName}”.`;
    const input = active.renameInput;
    const submit = active.renameSubmit;
    if (input) {
      const el = input.element as HTMLInputElement;
      if (el.value !== state.value) input.update({ value: state.value });
    }
    if (submit) submit.update({ disabled: !state.value.trim() });
  };

  const update = (dialog: FolderEntryDialogState) => {
    if (destroyed) return;
    if (dialog === null) {
      closeCurrent(false);
      return;
    }
    const key = keyFor(dialog);
    if (current && current.key === key) {
      if (dialog.kind === "rename" && current.state.kind === "rename") {
        syncRename(current, dialog);
      }
      return;
    }
    closeCurrent(false);
    open(dialog, key);
  };

  return {
    update,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      closeCurrent(false);
    },
  };
}
