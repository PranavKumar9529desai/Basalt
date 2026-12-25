/**
 * Shared inline form editor: uncontrolled vanilla input plus sr-only submit
 * button, with Enter/blur submit, Escape cancel and one-commit guarding.
 */
import {
  mountVanillaButton,
  mountVanillaInput,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaInputOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";

export interface InlineEditorOptions {
  readonly initialValue: string;
  readonly inputLabel: string;
  readonly submitLabel: string;
  readonly inputClassName: string;
  readonly formClassName?: string;
  readonly placeholder?: string;
  readonly onCommit: (value: string) => void;
  readonly onCancel?: () => void;
}

export interface InlineEditorHandle {
  readonly element: HTMLFormElement;
  focus(): void;
  destroy(): void;
}

export function mountInlineEditor(
  options: InlineEditorOptions,
): InlineEditorHandle {
  const disposables = new DisposableStore();
  const form = document.createElement("form");
  form.className = options.formClassName ?? "flex min-w-0 flex-1";

  const input: VanillaControl<VanillaInputOptions> = mountVanillaInput({
    defaultValue: options.initialValue,
    ariaLabel: options.inputLabel,
    className: options.inputClassName,
    attributes: options.placeholder
      ? { placeholder: options.placeholder }
      : undefined,
  });
  const inputEl = input.element as HTMLInputElement;
  inputEl.value = options.initialValue;

  const submit: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "submit",
    ariaLabel: options.submitLabel,
    className: "sr-only",
    attributes: { tabindex: -1 },
    onClick: () => commit(),
  });
  submit.element.textContent = "Confirm";
  form.append(inputEl, submit.element);

  let finished = false;
  const commit = () => {
    if (finished) return;
    finished = true;
    options.onCommit(inputEl.value);
  };
  const cancel = () => {
    if (finished) return;
    finished = true;
    options.onCancel?.();
  };

  disposables.addEventListener(form, "submit", (event) => {
    event.preventDefault();
    commit();
  });
  disposables.addEventListener(inputEl, "keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    if (key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    } else if (key === "Enter") {
      event.preventDefault();
      commit();
    }
  });
  disposables.addEventListener(inputEl, "blur", () => {
    commit();
  });

  return {
    element: form,
    focus() {
      inputEl.focus();
      inputEl.select();
    },
    destroy() {
      finished = true;
      disposables.dispose();
      input.destroy();
      submit.destroy();
    },
  };
}
