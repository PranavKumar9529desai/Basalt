import {
  mountVanillaButton,
  mountVanillaInput,
} from "@workspace/ui/components/ui/vanilla-primitive";

export interface BookmarkRenameFormOptions {
  readonly icon?: Element | null;
  readonly value: string;
  readonly inputLabel: string;
  readonly confirmLabel: string;
  readonly onValueChange: (value: string) => void;
  readonly onCommit: (value: string) => void;
  readonly onCancel: () => void;
}

export interface BookmarkRenameFormHandle {
  readonly element: HTMLFormElement;
  readonly inputEl: HTMLInputElement;
  destroy(): void;
}

export function mountBookmarkRenameForm(
  options: BookmarkRenameFormOptions,
): BookmarkRenameFormHandle {
  const form = document.createElement("form");
  form.className = "flex h-7 items-center gap-1.5 px-1";
  if (options.icon) form.appendChild(options.icon);

  const input = mountVanillaInput({
    type: "text",
    value: options.value,
    ariaLabel: options.inputLabel,
    className:
      "h-6 sat-type-compact px-1 py-0 bg-transparent border-0 focus-visible:ring-0",
    onValueChange: (value) => {
      options.onValueChange(value);
      input.update({ value });
    },
  });
  const inputEl = input.element as HTMLInputElement;
  const onValue = () => options.onValueChange(inputEl.value);
  const onBlur = () => options.onCommit(inputEl.value);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      options.onCancel();
    } else if (event.key === "Enter") {
      event.preventDefault();
      options.onCommit(inputEl.value);
    }
  };
  inputEl.addEventListener("input", onValue);
  inputEl.addEventListener("change", onValue);
  inputEl.addEventListener("blur", onBlur);
  inputEl.addEventListener("keydown", onKeyDown);

  const submit = mountVanillaButton({
    type: "submit",
    ariaLabel: options.confirmLabel,
    attributes: { tabindex: -1 },
    className: "sr-only",
    onClick: () => options.onCommit(inputEl.value),
  });
  submit.element.textContent = "Confirm";
  const onSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    options.onCommit(inputEl.value);
  };
  form.addEventListener("submit", onSubmit);
  form.append(inputEl, submit.element);

  let destroyed = false;
  return {
    element: form,
    inputEl,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      inputEl.removeEventListener("input", onValue);
      inputEl.removeEventListener("change", onValue);
      inputEl.removeEventListener("blur", onBlur);
      inputEl.removeEventListener("keydown", onKeyDown);
      form.removeEventListener("submit", onSubmit);
      input.destroy();
      submit.destroy();
    },
  };
}
