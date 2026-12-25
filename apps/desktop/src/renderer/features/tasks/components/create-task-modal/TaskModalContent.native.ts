import type {
  VanillaButtonOptions,
  VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type {
  LabeledSelectHandle,
  NativeInputField,
  NativeRecurrenceFieldHandle,
  NativeTagFieldHandle,
} from "./Fields.native";

export const GHOST_BUTTON_CLASS =
  "inline-flex h-[30px] min-w-0 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border border-transparent bg-clip-padding px-3 sat-type-body font-normal whitespace-nowrap text-[var(--sat-text-secondary)] outline-hidden transition-all hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] disabled:pointer-events-none disabled:opacity-50";

export const PRIMARY_BUTTON_CLASS =
  "inline-flex h-[30px] min-w-0 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border border-transparent bg-[var(--sat-accent-fill)] px-3 sat-type-body font-normal whitespace-nowrap text-[var(--sat-text-on-accent)] outline-hidden transition-all hover:brightness-110 disabled:pointer-events-none disabled:opacity-50";

export interface TaskModalContentRefs {
  description: NativeInputField;
  statusSelect: LabeledSelectHandle | null;
  prioritySelect: LabeledSelectHandle;
  due: NativeInputField;
  scheduled: NativeInputField;
  start: NativeInputField;
  recurrence: NativeRecurrenceFieldHandle;
  tagField: NativeTagFieldHandle;
  errorEl: HTMLParagraphElement;
  submitButton: VanillaControl<VanillaButtonOptions>;
  cancelButton: VanillaControl<VanillaButtonOptions>;
  closeButton: VanillaControl<VanillaButtonOptions>;
  cleanup: Array<() => void>;
}


export function renderTaskModalError(
  refs: TaskModalContentRefs | null,
  error: string | null,
): void {
  if (!refs) return;
  if (error === null || error === "") {
    refs.errorEl.textContent = "";
    refs.errorEl.hidden = true;
    refs.errorEl.removeAttribute("role");
    return;
  }
  refs.errorEl.textContent = error;
  refs.errorEl.hidden = false;
  refs.errorEl.setAttribute("role", "alert");
}

export function renderTaskModalBusy(
  refs: TaskModalContentRefs | null,
  isSaving: boolean,
  mode: "create" | "edit" | null,
): void {
  if (!refs) return;
  refs.submitButton.update({ disabled: isSaving });
  refs.cancelButton.update({ disabled: isSaving });
  refs.submitButton.element.textContent = isSaving
    ? "Saving…"
    : mode === "edit"
      ? "Save"
      : "Create";
}
