import {
  mountVanillaButton,
  mountVanillaDialog,
  mountVanillaInput,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaDialog,
  type VanillaInputOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DIALOG_CONTENT_CLASS, DIALOG_OVERLAY_CLASS } from "@workspace/ui/lib/dialogClasses";
import { cn } from "@workspace/ui/lib/utils";

import { createPluginsStore, type PluginsStore } from "../store";
import type { PluginPromptPayload } from "../types";

const PROMPT_TIMEOUT_MS = 120_000;

export interface PluginPromptDialogHandle {
  destroy(): void;
}

export interface PluginPromptDialogOptions {
  store?: PluginsStore;
}

const PROMPT_CONTENT_CLASS = cn(
  DIALOG_CONTENT_CLASS,
  "sm:max-w-[400px] bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)]",
);

const GHOST_BUTTON_CLASS =
  "inline-flex h-[30px] min-w-0 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border border-transparent bg-clip-padding px-3 sat-type-body text-[var(--sat-text-secondary)] outline-hidden hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] disabled:pointer-events-none disabled:opacity-50";

const PRIMARY_BUTTON_CLASS =
  "inline-flex h-[30px] min-w-0 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border border-transparent bg-[var(--sat-accent-fill)] px-3 sat-type-body text-[var(--sat-text-on-accent)] outline-hidden hover:brightness-110 disabled:pointer-events-none disabled:opacity-50";

/**
 * Native plugin prompt dialog (ADR-0151): single-line input prompt with
 * submit/cancel, Escape/dismiss cancellation, and the 120s auto-cancel
 * ceiling mirrored from the backend.
 */
export function mountPluginPromptDialog(
  options: PluginPromptDialogOptions = {},
): PluginPromptDialogHandle {
  const store = options.store ?? createPluginsStore();
  let destroyed = false;
  let dialog: VanillaDialog | null = null;
  let renderedPromptId: number | null = null;
  let renderedPrompt: PluginPromptPayload | null = null;
  let promptValue = "";
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let titleEl: HTMLHeadingElement | null = null;
  let formEl: HTMLFormElement | null = null;
  let submitControl: VanillaControl<VanillaButtonOptions> | null = null;
  let inputControl: VanillaControl<VanillaInputOptions> | null = null;
  let cancelControl: VanillaControl<VanillaButtonOptions> | null = null;

  const clearTimeoutHandle = (): void => {
    if (timeout !== null) {
      clearTimeout(timeout);
      timeout = null;
    }
  };

  const teardown = (): void => {
    clearTimeoutHandle();
    submitControl?.destroy();
    submitControl = null;
    cancelControl?.destroy();
    cancelControl = null;
    inputControl?.destroy();
    inputControl = null;
    dialog?.destroy();
    dialog = null;
    titleEl = null;
    formEl = null;
    renderedPromptId = null;
    renderedPrompt = null;
    promptValue = "";
  };

  const resolveCurrent = (value: string | null): void => {
    const id = renderedPromptId;
    if (id === null) return;
    void store.getState().resolvePrompt(id, value);
  };

  const submit = (): void => {
    if (promptValue.trim().length === 0) return;
    resolveCurrent(promptValue);
  };

  const buildDialog = (prompt: PluginPromptPayload): void => {
    promptValue = "";
    renderedPromptId = prompt.id;
    renderedPrompt = prompt;
    const updateSubmitDisabled = (value: string): void => {
      submitControl?.update({ disabled: value.trim().length === 0 });
    };
    const applyValue = (value: string): void => {
      promptValue = value;
      inputControl?.update({ value });
      updateSubmitDisabled(value);
    };

    dialog = mountVanillaDialog({
      open: true,
      modal: true,
      className: PROMPT_CONTENT_CLASS,
      overlayClassName: DIALOG_OVERLAY_CLASS,
      contentAttributes: {
        "data-slot": "dialog-content",
        "aria-label": prompt.title || "Plugin prompt",
      },
      overlayAttributes: { "data-slot": "dialog-backdrop" },
      onOpenChange: (open) => {
        if (!open) resolveCurrent(null);
      },
      onContentChange: (content) => {
        if (!content) return;
        content.replaceChildren();
        const header = document.createElement("div");
        header.setAttribute("data-slot", "dialog-header");
        header.className = "gap-2 flex flex-col";
        titleEl = document.createElement("h2");
        titleEl.setAttribute("data-slot", "dialog-title");
        titleEl.className = "sat-type-title leading-none font-medium";
        titleEl.textContent = prompt.title;
        header.appendChild(titleEl);

        formEl = document.createElement("form");
        formEl.className = "py-2";
        formEl.addEventListener("submit", (event) => {
          event.preventDefault();
          submit();
        });

        const input = mountVanillaInput({
          ariaLabel: prompt.title || "Plugin prompt",
          className:
            "h-[30px] w-full min-w-0 rounded-[6px] border border-[var(--sat-layout-border)] bg-transparent px-2 py-1 sat-type-default text-[var(--sat-text-primary)] outline-hidden placeholder:text-[var(--sat-text-muted)] focus-visible:border-[var(--sat-accent-fill)]",
          value: "",
          attributes: prompt.placeholder
            ? { placeholder: prompt.placeholder }
            : {},
          onValueChange: (value) => applyValue(value),
        });
        inputControl = input;
        const inputEl = input.element as HTMLInputElement;
        const onChange = (): void => applyValue(inputEl.value);
        inputEl.addEventListener("change", onChange);
        inputEl.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          }
        });

        const footer = document.createElement("div");
        footer.setAttribute("data-slot", "dialog-footer");
        footer.className = "mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end";

        const cancel = mountVanillaButton({
          type: "button",
          className: GHOST_BUTTON_CLASS,
          onClick: () => resolveCurrent(null),
        });
        cancel.element.textContent = "Cancel";
        cancelControl = cancel;

        const ok = mountVanillaButton({
          type: "button",
          disabled: true,
          className: PRIMARY_BUTTON_CLASS,
          onClick: submit,
        });
        ok.element.textContent = "OK";
        submitControl = ok;

        footer.append(cancel.element, ok.element);
        formEl.append(input.element, footer);
        content.append(header, formEl);
      },
    });

    clearTimeoutHandle();
    timeout = setTimeout(() => {
      timeout = null;
      const id = prompt.id;
      void store.getState().resolvePrompt(id, null);
    }, PROMPT_TIMEOUT_MS);
  };

  const sync = (): void => {
    if (destroyed) return;
    const prompt = store.getState().pendingPrompt;
    if (!prompt) {
      teardown();
      return;
    }
    if (dialog && renderedPromptId === prompt.id) {
      if (renderedPrompt !== prompt) {
        renderedPrompt = prompt;
        if (titleEl) titleEl.textContent = prompt.title;
        inputControl?.update({
          ariaLabel: prompt.title || "Plugin prompt",
          attributes: prompt.placeholder
            ? { placeholder: prompt.placeholder }
            : {},
        });
        if (dialog.content[0]) {
          dialog.content[0].setAttribute(
            "aria-label",
            prompt.title || "Plugin prompt",
          );
        }
      }
      return;
    }
    teardown();
    buildDialog(prompt);
  };

  const unsubscribe = store.subscribe(sync);
  sync();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      teardown();
    },
  };
}
