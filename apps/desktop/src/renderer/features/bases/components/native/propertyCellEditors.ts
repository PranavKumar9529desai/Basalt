/**
 * Native Bases inline scalar/select/date cell editors (ADR-0151) with the
 * shared commit/cancel/Tab session contract and date-preset popover.
 */
import { mountVanillaInput } from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type { PropertyMutationOp } from "../../lib/commands";
import {
  formatCell,
  parsePropertyInput,
  type PropertyTypeId,
} from "../../lib/formatCell";
import { isTaskDateField, presetDateValue } from "../../lib/datePresets";
import type { ValueOptions } from "../../lib/valueOptions";
import type { BaseCellValue, BaseColumn } from "../../types";
import {
  mountDatePresetPopover,
  type NativeDatePresetPopoverHandle,
} from "./datePresetPopover";
import { bindInputChangeFallback } from "./inputBridge";
import { mountPropertySelectEditor } from "./propertySelectEditor";
import { mountPropertySuggestionInput } from "./propertySuggestionInput";

export interface MountPropertyCellEditorOptions {
  readonly value: BaseCellValue | undefined;
  readonly column: BaseColumn;
  readonly propType: PropertyTypeId;
  readonly className?: string;
  readonly valueOptions?: ValueOptions;
  readonly container?: HTMLElement;
  readonly onMutate: (op: PropertyMutationOp) => Promise<void> | void;
  readonly onCancelEdit?: () => void;
  readonly onTabMove?: (direction: 1 | -1) => void;
}

export interface PropertyCellEditorHandle {
  readonly element: HTMLElement;
  focus(): void;
  destroy(): void;
}

export interface CellEditSession {
  isFinished(): boolean;
  commit(op?: PropertyMutationOp): boolean;
  cancel(): boolean;
  tab(direction: 1 | -1, op?: PropertyMutationOp): boolean;
}

export function createCellEditSession(options: {
  readonly onMutate: (op: PropertyMutationOp) => Promise<void> | void;
  readonly onCancelEdit?: () => void;
  readonly onTabMove?: (direction: 1 | -1) => void;
}): CellEditSession {
  let finished = false;
  let committed = false;
  const finish = (
    op: PropertyMutationOp | undefined,
    after: () => void,
  ): boolean => {
    if (finished) return false;
    finished = true;
    if (op && !committed) {
      committed = true;
      void options.onMutate(op);
    }
    after();
    return true;
  };
  return {
    isFinished: () => finished,
    commit: (op) => finish(op, () => options.onCancelEdit?.()),
    cancel: () => finish(undefined, () => options.onCancelEdit?.()),
    tab: (direction, op) =>
      finish(op, () => {
        if (options.onTabMove) options.onTabMove(direction);
        else options.onCancelEdit?.();
      }),
  };
}

function toDatetimeLocalValue(raw: string): string {
  if (!raw) return "";
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  return match ? `${match[1]}T${match[2]}` : raw;
}

export function mountPropertyCellEditor(
  options: MountPropertyCellEditorOptions,
): PropertyCellEditorHandle {
  const disposables = new DisposableStore();
  const { value, column, propType, className, valueOptions, onMutate } = options;
  const session = createCellEditSession({
    onMutate,
    onCancelEdit: options.onCancelEdit,
    onTabMove: options.onTabMove,
  });
  let datePreset: NativeDatePresetPopoverHandle | null = null;

  const frame = document.createElement("div");
  frame.className = "min-w-0 flex-1";
  disposables.addEventListener(frame, "click", (event) =>
    event.stopPropagation(),
  );

  const setOpFor = (text: string): PropertyMutationOp => ({
    op: "set",
    value: parsePropertyInput(propType, text),
  });

  if (valueOptions?.editorKind === "select") {
    const editor = mountPropertySelectEditor({
      value,
      columnName: column.name,
      options: valueOptions.values,
      container: options.container,
      onCommit: (nextValue) => {
        session.commit(setOpFor(nextValue));
      },
      onTabMove: options.onTabMove
        ? (direction, nextValue) => {
            session.tab(direction, setOpFor(nextValue));
          }
        : undefined,
      onCancel: () => {
        session.cancel();
      },
    });
    disposables.add(() => editor.destroy());
    frame.appendChild(editor.element);
    return {
      element: frame,
      focus: () => editor.focus(),
      destroy: () => disposables.dispose(),
    };
  }

  let draft =
    propType === "datetime"
      ? toDatetimeLocalValue(formatCell(value))
      : propType === "link"
        ? value?.type === "link"
          ? value.path || value.name
          : formatCell(value)
        : formatCell(value);

  const inputType =
    propType === "number"
      ? "number"
      : propType === "date"
        ? "date"
        : propType === "datetime"
          ? "datetime-local"
          : "text";

  const setOp = (): PropertyMutationOp => setOpFor(draft);

  const scalarOptions =
    propType === "text" && valueOptions?.editorKind === "text"
      ? valueOptions.values
      : [];
  const showDatePresets =
    (propType === "date" || propType === "datetime") &&
    isTaskDateField(column.id);
  const cellInputClassName = [
    "h-6 w-full rounded-none border-0 bg-transparent px-0 py-0 shadow-none sat-type-compact dark:bg-transparent",
    propType === "number" && "tabular-nums",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  let inputElement: HTMLElement;
  let focusInput: () => void;

  if (scalarOptions.length > 0) {
    const suggestion = mountPropertySuggestionInput({
      value: draft,
      options: scalarOptions,
      ariaLabel: `Edit ${column.name}`,
      className: cellInputClassName,
      onChange: (next) => {
        draft = next;
      },
      onCommit: (text) => {
        if (session.isFinished()) return;
        draft = text;
        session.commit(setOpFor(text));
      },
      onTabMove: options.onTabMove
        ? (direction, text) => {
            if (session.isFinished()) return;
            draft = text;
            session.tab(direction, setOpFor(text));
          }
        : undefined,
      onEscape: () => {
        session.cancel();
      },
    });
    disposables.add(() => suggestion.destroy());
    disposables.addEventListener(suggestion.inputEl, "click", (event) =>
      event.stopPropagation(),
    );
    inputElement = suggestion.element;
    focusInput = () => suggestion.focus();
  } else {
    const input = mountVanillaInput({
      type: inputType,
      ariaLabel: `Edit ${column.name}`,
      value: draft,
      className: cellInputClassName,
      attributes: propType === "number" ? { step: "any" } : undefined,
      onValueChange: (next) => {
        draft = next;
        input.update({ value: next });
      },
    });
    disposables.add(() => input.destroy());
    const inputEl = input.element as HTMLInputElement;
    bindInputChangeFallback(
      inputEl,
      () => draft,
      (next) => {
        draft = next;
        input.update({ value: next });
      },
      disposables,
    );
    disposables.addEventListener(inputEl, "click", (event) =>
      event.stopPropagation(),
    );
    disposables.addEventListener(inputEl, "keydown", (event) => {
      const keyEvent = event as KeyboardEvent;
      if (keyEvent.key === "Enter") {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        session.commit(setOp());
      } else if (keyEvent.key === "Escape") {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        session.cancel();
      } else if (keyEvent.key === "Tab" && options.onTabMove) {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        session.tab(keyEvent.shiftKey ? -1 : 1, setOp());
      }
    });
    const handleBlur = (event?: Event) => {
      if (session.isFinished()) return;
      if (showDatePresets) {
        const related =
          event instanceof FocusEvent && event.relatedTarget instanceof Node
            ? event.relatedTarget
            : null;
        if (datePreset?.contains(related)) return;
        if (datePreset?.contains(document.activeElement)) return;
      }
      session.commit(setOp());
    };
    disposables.addEventListener(inputEl, "blur", handleBlur);
    disposables.addEventListener(inputEl, "focusout", handleBlur);
    inputElement = inputEl;
    focusInput = () => inputEl.focus();
  }

  if (showDatePresets) {
    const preset = mountDatePresetPopover({
      anchor: inputElement,
      open: true,
      columnName: column.name,
      container: options.container,
      onOpenChange: (open, reason) => {
        if (open) return;
        if (reason === "escape-key") {
          session.cancel();
          return;
        }
        session.commit(setOp());
      },
      onPick: (days) => {
        if (session.isFinished()) return;
        draft =
          inputElement instanceof HTMLInputElement
            ? inputElement.value
            : draft;
        session.commit(
          days === null
            ? { op: "clear" }
            : {
                op: "set",
                value: parsePropertyInput(
                  propType,
                  presetDateValue(propType, draft, days),
                ),
              },
        );
      },
    });
    datePreset = preset;
    disposables.add(() => preset.destroy());
    frame.appendChild(preset.element);
  } else {
    frame.appendChild(inputElement);
  }
  queueMicrotask(() => focusInput());

  return {
    element: frame,
    focus: focusInput,
    destroy: () => disposables.dispose(),
  };
}
