/**
 * Native Vanilla TS + vanilla-primitive cell renderer & inline editor for all
 * 7 Bases `PropertyType`s (T38 / #637 proof slice, ADR-0151).
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaCheckbox,
  mountVanillaInput,
  mountVanillaSelect,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { cn } from "@workspace/ui/lib/utils";
import { DisposableStore } from "@workspace/utils/pure";
import type { PropertyMutationOp } from "../../lib/commands";
import {
  formatCell,
  listItemsFromCell,
  parsePropertyInput,
  resolvePropertyType,
} from "../../lib/formatCell";
import { isEditableNotePath } from "../../lib/table";
import type { ValueOptions } from "../../lib/valueOptions";
import type { BaseCellValue, BaseColumn } from "../../types";
import { mountPropertySuggestionInput } from "./propertySuggestionInput";

export interface MountPropertyCellOptions {
  readonly value: BaseCellValue | undefined;
  readonly column: BaseColumn;
  readonly rowPath: string;
  readonly isFolder?: boolean;
  readonly editable?: boolean;
  readonly editing?: boolean;
  readonly valueOptions?: ValueOptions;
  readonly container?: HTMLElement;
  readonly className?: string;
  readonly onStartEdit?: () => void;
  readonly onCancelEdit?: () => void;
  readonly onMutate?: (op: PropertyMutationOp) => Promise<void> | void;
  readonly onOpenPath?: (path: string, event?: MouseEvent) => void;
  readonly onTabMove?: (direction: 1 | -1) => void;
}

export interface PropertyCellHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

function toDatetimeLocalValue(raw: string): string {
  if (!raw) return "";
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  return match ? `${match[1]}T${match[2]}` : raw;
}

export function mountPropertyCell(
  options: MountPropertyCellOptions,
): PropertyCellHandle {
  const disposables = new DisposableStore();
  const {
    value,
    column,
    rowPath,
    isFolder = false,
    editing = false,
    valueOptions,
    onStartEdit,
    onCancelEdit,
    onMutate,
    onOpenPath,
    onTabMove,
    className,
  } = options;
  const canEdit =
    (options.editable ??
      (column.editable && isEditableNotePath(rowPath) && !isFolder)) &&
    Boolean(onMutate);
  const propType = resolvePropertyType(column.kind, value);

  const destroyWith = (el: HTMLElement): PropertyCellHandle => ({
    element: el,
    destroy: () => disposables.dispose(),
  });

  if (column.id === "file.name") {
    const label = formatCell(value) || rowPath;
    if (onOpenPath) {
      const btn = mountVanillaButton({
        type: "button",
        className: cn(
          "max-w-full cursor-pointer truncate text-left sat-type-compact font-medium text-[var(--sat-text-primary)] hover:text-[var(--sat-accent-primary)] hover:underline",
          className,
        ),
        attributes: { "data-property-link": rowPath },
        onClick: (event) => {
          event?.stopPropagation();
          onOpenPath(rowPath, event as MouseEvent | undefined);
        },
      });
      btn.element.textContent = label;
      disposables.add(() => btn.destroy());
      return destroyWith(btn.element);
    }
    const span = document.createElement("span");
    span.className = cn("truncate sat-type-compact", className);
    span.textContent = label;
    return destroyWith(span);
  }

  if (propType === "checkbox") {
    const wrap = document.createElement("div");
    wrap.className = cn("flex items-center", className);
    const cb = mountVanillaCheckbox({
      checked: value?.type === "checkbox" ? value.value : false,
      disabled: !canEdit,
      ariaLabel: column.name,
      onCheckedChange: (next) => {
        if (!canEdit || !onMutate) return;
        void onMutate({
          op: "set",
          value: { type: "checkbox", value: next === true },
        });
      },
    });
    disposables.addEventListener(cb.element, "click", (e) => e.stopPropagation());
    disposables.add(() => cb.destroy());
    wrap.appendChild(cb.element);
    return destroyWith(wrap);
  }

  if (propType === "list") {
    const items = listItemsFromCell(value);
    const wrap = document.createElement("div");
    wrap.className = cn(
      "flex min-w-0 flex-1 flex-wrap items-center gap-1",
      className,
    );
    disposables.addEventListener(wrap, "click", (e) => {
      if (editing) e.stopPropagation();
    });

    for (const item of items) {
      const badge = document.createElement("span");
      badge.className =
        "inline-flex items-center gap-1 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-1.5 py-0 sat-type-micro font-normal text-[var(--sat-text-primary)]";
      const text = document.createElement("span");
      text.className = "max-w-32 truncate";
      text.textContent = item;
      badge.appendChild(text);

      if (editing && canEdit && onMutate) {
        const rm = mountVanillaButton({
          type: "button",
          ariaLabel: `Remove ${item}`,
          className:
            "inline-flex cursor-pointer items-center text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
          onClick: (event) => {
            event?.stopPropagation();
            void onMutate({
              op: "listRemove",
              item: { type: "text", value: item },
            });
          },
        });
        const xIcon = createIconSvg("x", { size: 10 });
        if (xIcon) rm.element.appendChild(xIcon);
        disposables.add(() => rm.destroy());
        badge.appendChild(rm.element);
      }
      wrap.appendChild(badge);
    }

    if (editing && canEdit && onMutate) {
      let tagDraft = "";
      let finished = false;
      const input = mountVanillaInput({
        ariaLabel: `Add to ${column.name}`,
        value: "",
        className:
          "h-5 min-w-14 flex-1 border-0 bg-transparent px-0 sat-type-compact text-[var(--sat-text-primary)] outline-none",
        attributes: { placeholder: "Add…" },
        onValueChange: (next) => {
          tagDraft = next;
          input.update({ value: next });
        },
      });
      disposables.add(() => input.destroy());
      const inputEl = input.element as HTMLInputElement;
      disposables.addEventListener(inputEl, "keydown", (event) => {
        const keyEvent = event as KeyboardEvent;
        if (keyEvent.key === "Enter") {
          keyEvent.preventDefault();
          keyEvent.stopPropagation();
          const trimmed = tagDraft.trim();
          if (trimmed) {
            void onMutate({
              op: "listAdd",
              item: { type: "text", value: trimmed },
            });
          }
          finished = true;
          onCancelEdit?.();
        } else if (keyEvent.key === "Escape") {
          keyEvent.preventDefault();
          keyEvent.stopPropagation();
          finished = true;
          onCancelEdit?.();
        } else if (keyEvent.key === "Tab" && onTabMove) {
          keyEvent.preventDefault();
          keyEvent.stopPropagation();
          finished = true;
          onTabMove(keyEvent.shiftKey ? -1 : 1);
        }
      });
      disposables.addEventListener(inputEl, "blur", () => {
        if (finished) return;
        finished = true;
        onCancelEdit?.();
      });
      wrap.appendChild(inputEl);
      queueMicrotask(() => inputEl.focus());
      return destroyWith(wrap);
    }

    if (items.length === 0 && canEdit) {
      const dash = document.createElement("span");
      dash.className = "sat-type-micro text-[var(--sat-text-faint)] opacity-50";
      dash.textContent = "—";
      wrap.appendChild(dash);
    }

    if (canEdit && onStartEdit) {
      const btn = mountVanillaButton({
        type: "button",
        ariaLabel: `Edit ${column.name}`,
        className: "min-w-0 max-w-full cursor-pointer text-left",
        onClick: (event) => {
          event?.stopPropagation();
          onStartEdit();
        },
      });
      btn.element.appendChild(wrap);
      disposables.add(() => btn.destroy());
      return destroyWith(btn.element);
    }

    return destroyWith(wrap);
  }

  if (editing && canEdit && onMutate) {
    let finished = false;
    const frame = document.createElement("div");
    frame.className = "min-w-0 flex-1";
    disposables.addEventListener(frame, "click", (e) => e.stopPropagation());

    if (valueOptions?.editorKind === "select") {
      const currentRaw = formatCell(value);
      const select = mountVanillaSelect({
        ariaLabel: `Edit ${column.name}`,
        value: currentRaw || null,
        defaultOpen: true,
        container: options.container,
        triggerClassName: "h-6 w-full border-0 bg-transparent px-0 sat-type-compact",
        items: valueOptions.values.map((opt) => ({
          value: opt.value,
          label: opt.label,
        })),
        onValueChange: (next) => {
          if (finished || next === null) return;
          finished = true;
          void onMutate({
            op: "set",
            value: parsePropertyInput(propType, next),
          });
          onCancelEdit?.();
        },
        onOpenChange: (nextOpen) => {
          if (!nextOpen && !finished) {
            finished = true;
            onCancelEdit?.();
          }
        },
      });
      disposables.add(() => select.destroy());
      frame.appendChild(select.trigger);
      queueMicrotask(() => select.trigger.focus());
      return destroyWith(frame);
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

    const commit = (closeAfter = true) => {
      if (finished) return;
      finished = true;
      draft = inputEl.value;
      void onMutate({
        op: "set",
        value: parsePropertyInput(propType, draft),
      });
      if (closeAfter) onCancelEdit?.();
    };

    const hasScalarSuggestions =
      propType === "text" &&
      valueOptions?.editorKind === "text" &&
      valueOptions.values.length > 0;

    if (hasScalarSuggestions && valueOptions) {
      const suggestion = mountPropertySuggestionInput({
        value: draft,
        options: valueOptions.values,
        ariaLabel: `Edit ${column.name}`,
        className: cn(
          "h-6 w-full rounded-none border-0 bg-transparent px-0 py-0 shadow-none sat-type-compact text-[var(--sat-text-primary)] outline-none",
          className,
        ),
        onChange: (next) => {
          draft = next;
        },
        onCommit: (text) => {
          if (finished) return;
          finished = true;
          draft = text;
          void onMutate({
            op: "set",
            value: parsePropertyInput(propType, text),
          });
          onCancelEdit?.();
        },
        onTabMove: onTabMove
          ? (direction, text) => {
              if (finished) return;
              finished = true;
              void onMutate({
                op: "set",
                value: parsePropertyInput(propType, text),
              });
              onTabMove(direction);
            }
          : undefined,
        onEscape: () => {
          if (!finished) {
            finished = true;
            onCancelEdit?.();
          }
        },
      });
      disposables.add(() => suggestion.destroy());
      disposables.addEventListener(suggestion.inputEl, "click", (e) =>
        e.stopPropagation(),
      );
      frame.appendChild(suggestion.element);
      queueMicrotask(() => suggestion.focus());
      return destroyWith(frame);
    }

    const inputAttrs: Record<string, string | number | boolean | undefined> = {};
    if (propType === "number") inputAttrs.step = "any";

    const input = mountVanillaInput({
      type: inputType,
      ariaLabel: `Edit ${column.name}`,
      value: draft,
      className: cn(
        "h-6 w-full rounded-none border-0 bg-transparent px-0 py-0 shadow-none sat-type-compact text-[var(--sat-text-primary)] outline-none",
        propType === "number" && "tabular-nums",
        className,
      ),
      attributes: Object.keys(inputAttrs).length > 0 ? inputAttrs : undefined,
      onValueChange: (next) => {
        draft = next;
        input.update({ value: next });
      },
    });
    disposables.add(() => input.destroy());
    const inputEl = input.element as HTMLInputElement;

    disposables.addEventListener(inputEl, "click", (e) => e.stopPropagation());
    disposables.addEventListener(inputEl, "keydown", (event) => {
      const keyEvent = event as KeyboardEvent;
      if (keyEvent.key === "Enter") {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        commit(true);
      } else if (keyEvent.key === "Escape") {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        if (!finished) {
          finished = true;
          onCancelEdit?.();
        }
      } else if (keyEvent.key === "Tab" && onTabMove) {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        commit(false);
        onTabMove(keyEvent.shiftKey ? -1 : 1);
      }
    });
    disposables.addEventListener(inputEl, "blur", () => {
      if (!finished) commit(true);
    });

    frame.appendChild(inputEl);
    queueMicrotask(() => inputEl.focus());
    return destroyWith(frame);
  }

  if (propType === "link" && value?.type === "link") {
    const label = value.name || value.path;
    const wrap = document.createElement("div");
    wrap.className = cn("flex min-w-0 items-center gap-1", className);
    if (onOpenPath) {
      const linkBtn = mountVanillaButton({
        type: "button",
        className:
          "cursor-pointer truncate text-left sat-type-compact text-[var(--sat-accent-primary)] hover:underline",
        attributes: { "data-property-link": value.path },
        onClick: (event) => {
          event?.stopPropagation();
          onOpenPath(value.path, event as MouseEvent | undefined);
        },
      });
      linkBtn.element.textContent = label;
      disposables.add(() => linkBtn.destroy());
      wrap.appendChild(linkBtn.element);
    } else {
      const span = document.createElement("span");
      span.className = "truncate sat-type-compact text-[var(--sat-accent-primary)]";
      span.textContent = label;
      wrap.appendChild(span);
    }
    return destroyWith(wrap);
  }

  const display = formatCell(value);
  const scalar =
    column.id === "status" && display
      ? (() => {
          const badge = document.createElement("span");
          badge.className = cn(
            "inline-block max-w-full truncate rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-2 py-0 sat-type-micro font-medium text-[var(--sat-text-primary)]",
            className,
          );
          badge.textContent = display;
          return badge;
        })()
      : (() => {
          const span = document.createElement("span");
          span.className = cn(
            "block truncate sat-type-compact",
            (propType === "number" ||
              propType === "date" ||
              propType === "datetime") &&
              "tabular-nums",
            !display && "text-[var(--sat-text-faint)] opacity-50",
            className,
          );
          span.textContent = display || "—";
          return span;
        })();

  if (canEdit && onStartEdit) {
    const btn = mountVanillaButton({
      type: "button",
      ariaLabel: `Edit ${column.name}`,
      className: "min-w-0 max-w-full cursor-pointer truncate text-left",
      onClick: (event) => {
        event?.stopPropagation();
        onStartEdit();
      },
    });
    btn.element.appendChild(scalar);
    disposables.add(() => btn.destroy());
    return destroyWith(btn.element);
  }

  return destroyWith(scalar);
}
