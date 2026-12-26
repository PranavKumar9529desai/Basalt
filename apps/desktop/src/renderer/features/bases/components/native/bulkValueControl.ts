/**
 * Typed value-control strategy for the native Bases bulk edit bar
 * (ADR-0151): closed select, suggestion combobox, or native input, with
 * focus-preserving in-place updates and DOM change-event fallback.
 */
import {
  mountVanillaInput,
  mountVanillaSelect,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type { PropertyTypeId } from "../../lib/formatCell";
import type { ValueOptions } from "../../lib/valueOptions";
import type { BaseColumn } from "../../types";
import type { BulkEditOpKind } from "../../lib/bulkEditModel";
import { bindInputChangeFallback } from "./inputBridge";
import { mountSuggestionInput } from "./suggestionInput";

export interface BulkValueControlState {
  readonly activeCol: BaseColumn;
  readonly propType: PropertyTypeId;
  readonly effectiveOp: BulkEditOpKind;
  readonly valueOptions: ValueOptions;
}

export interface MountBulkValueControlOptions {
  readonly host: HTMLElement;
  readonly getState: () => BulkValueControlState | null;
  readonly getDraft: () => string;
  readonly setDraft: (next: string) => void;
  readonly onDraftChange: (next: string) => void;
  readonly onEnter: () => void;
  readonly onDateBlur: () => void;
}

export interface BulkValueControlHandle {
  sync(): void;
  destroy(): void;
}

type ValueControl =
  | { kind: "select"; control: ReturnType<typeof mountVanillaSelect> }
  | { kind: "suggestion"; control: ReturnType<typeof mountSuggestionInput> }
  | { kind: "input"; control: ReturnType<typeof mountVanillaInput> };

function valuePlaceholder(propType: string): string {
  return propType === "checkbox"
    ? "true / false"
    : propType === "date"
      ? "YYYY-MM-DD"
      : propType === "datetime"
        ? "YYYY-MM-DD HH:mm"
        : "Value…";
}

export function createBulkValueControl(
  options: MountBulkValueControlOptions,
): BulkValueControlHandle {
  const rootStore = new DisposableStore();
  let controlStore = new DisposableStore();
  let control: ValueControl | null = null;
  let disposed = false;

  const clear = () => {
    control?.control.destroy();
    control = null;
    controlStore.dispose();
    controlStore = new DisposableStore();
    options.host.replaceChildren();
  };

  return {
    sync() {
      if (disposed) return;
      const state = options.getState();
      const needsValue =
        state &&
        (state.effectiveOp === "set" ||
          state.effectiveOp === "add" ||
          state.effectiveOp === "remove");
      if (!state || !needsValue) {
        clear();
        return;
      }
      const placeholder = valuePlaceholder(state.propType);
      const isSelectValue =
        state.effectiveOp === "set" &&
        state.valueOptions.editorKind === "select";
      const suggestions = isSelectValue ? [] : state.valueOptions.values;

      if (isSelectValue) {
        if (control?.kind !== "select") {
          clear();
          const select = mountVanillaSelect({
            ariaLabel: "Bulk edit value",
            placeholder: state.activeCol.name,
            triggerClassName:
              "h-6 w-36 cursor-pointer rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-wash-hover)]",
            items: [],
            onValueChange: (next) => {
              if (next === null) return;
              options.setDraft(next);
              options.onDraftChange(next);
            },
          });
          control = { kind: "select", control: select };
          options.host.replaceChildren(select.trigger);
        }
        if (control.kind === "select") {
          control.control.update({
            value: options.getDraft() || null,
            placeholder: state.activeCol.name,
            items: state.valueOptions.values.map((item) => ({
              value: item.value,
              label: item.label,
            })),
          });
        }
        return;
      }

      if (suggestions.length > 0) {
        if (control?.kind !== "suggestion") {
          clear();
          const suggestion = mountSuggestionInput({
            value: options.getDraft(),
            options: suggestions,
            ariaLabel: "Bulk edit value",
            placeholder,
            inputClassName:
              "h-7 w-44 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none",
            onChange: (next) => {
              options.setDraft(next);
              options.onDraftChange(next);
            },
            onEnter: options.onEnter,
          });
          control = { kind: "suggestion", control: suggestion };
          options.host.replaceChildren(suggestion.element);
        }
        if (control.kind === "suggestion") {
          control.control.update({
            value: options.getDraft(),
            options: suggestions,
            placeholder,
          });
        }
        return;
      }

      const inputType =
        (
          {
            number: "number",
            date: "date",
            datetime: "datetime-local",
          } as Record<string, string>
        )[state.propType] ?? "text";
      if (control?.kind !== "input") {
        clear();
        const input = mountVanillaInput({
          type: inputType,
          value: options.getDraft(),
          ariaLabel: "Bulk edit value",
          className:
            "h-7 w-44 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none",
          attributes: {
            placeholder,
            ...(state.propType === "number" ? { step: "any" } : {}),
          },
          onValueChange: (next) => {
            if (options.getDraft() === next) return;
            options.setDraft(next);
            input.update({ value: next });
            options.onDraftChange(next);
          },
        });
        const inputEl = input.element as HTMLInputElement;
        bindInputChangeFallback(
          inputEl,
          options.getDraft,
          (next) => {
            options.setDraft(next);
            input.update({ value: next });
            options.onDraftChange(next);
          },
          controlStore,
        );
        controlStore.addEventListener(inputEl, "keydown", (event) => {
          if ((event as KeyboardEvent).key === "Enter") {
            event.preventDefault();
            options.onEnter();
          }
        });
        controlStore.addEventListener(inputEl, "blur", () => {
          const live = options.getState();
          if (live?.propType === "date" || live?.propType === "datetime") {
            options.onDateBlur();
          }
        });
        control = { kind: "input", control: input };
        options.host.replaceChildren(inputEl);
      } else if (control.kind === "input") {
        const currentInput = control.control.element as HTMLInputElement;
        if (inputType !== currentInput.getAttribute("type")) {
          currentInput.setAttribute("type", inputType);
        }
        currentInput.setAttribute("placeholder", placeholder);
        control.control.update({ value: options.getDraft() });
      }
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      clear();
      controlStore.dispose();
      rootStore.dispose();
    },
  };
}
