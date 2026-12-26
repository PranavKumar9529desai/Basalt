/**
 * Native Vanilla TS cell renderer & inline editor shell for all 7 Bases
 * property types (ADR-0151), delegating complex editors to sibling modules.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaCheckbox,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { cn } from "@workspace/ui/lib/utils";
import { DisposableStore } from "@workspace/utils/pure";
import type { PropertyMutationOp } from "../../lib/commands";
import {
  formatCell,
  listItemsFromCell,
  resolvePropertyType,
} from "../../lib/formatCell";
import { isEditableNotePath } from "../../lib/table";
import type { ValueOptions } from "../../lib/valueOptions";
import type { BaseCellValue, BaseColumn } from "../../types";
import { mountPropertyCellEditor } from "./propertyCellEditors";
import { mountPropertyTagEditor } from "./propertyTagEditor";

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
  readonly compact?: boolean;
  readonly editOnClick?: boolean;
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
    compact = false,
    editOnClick = true,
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
          const mouseEvent = event as MouseEvent | undefined;
          if (
            mouseEvent &&
            (mouseEvent.metaKey || mouseEvent.ctrlKey || mouseEvent.shiftKey)
          ) {
            return;
          }
          onOpenPath(rowPath, mouseEvent);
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
    disposables.addEventListener(
      wrap,
      "click",
      (event) => {
        const mouseEvent = event as MouseEvent;
        if (
          mouseEvent.metaKey ||
          mouseEvent.ctrlKey ||
          mouseEvent.shiftKey
        ) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
      true,
    );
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
    disposables.add(() => cb.destroy());
    wrap.appendChild(cb.element);
    return destroyWith(wrap);
  }

  if (propType === "list") {
    const items = listItemsFromCell(value);
    if (editing && canEdit && onMutate) {
      const frame = document.createElement("div");
      frame.className = "min-w-0 flex-1";
      disposables.addEventListener(frame, "click", (event) =>
        event.stopPropagation(),
      );
      const editor = mountPropertyTagEditor({
        ariaLabel: `Add to ${column.name}`,
        items,
        valueOptions,
        isTagColumn: column.id === "file.tags" || column.id === "tags",
        onAdd: (tag) => {
          void onMutate({
            op: "listAdd",
            item: { type: "text", value: tag },
          });
        },
        onRemove: (tag) => {
          void onMutate({
            op: "listRemove",
            item: { type: "text", value: tag },
          });
        },
        onFinish: () => onCancelEdit?.(),
        onTabMove: onTabMove
          ? (direction) => onTabMove(direction)
          : undefined,
      });
      disposables.add(() => editor.destroy());
      frame.appendChild(editor.element);
      queueMicrotask(() => editor.focus());
      return destroyWith(frame);
    }

    const wrap = document.createElement("div");
    wrap.className = cn(
      "flex min-w-0 flex-wrap items-center gap-1",
      className,
    );
    for (const item of items) {
      const badge = document.createElement("span");
      badge.className =
        "inline-flex items-center gap-1 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-1.5 py-0 sat-type-micro font-normal text-[var(--sat-text-primary)]";
      const text = document.createElement("span");
      text.className = "max-w-32 truncate";
      text.textContent = item;
      badge.appendChild(text);
      wrap.appendChild(badge);
    }
    if (items.length === 0 && canEdit && !compact) {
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
      });
      btn.element.appendChild(wrap);
      if (editOnClick) {
        disposables.addEventListener(btn.element, "click", (event) => {
          event.stopPropagation();
          onStartEdit();
        });
      } else {
        disposables.addEventListener(btn.element, "dblclick", (event) => {
          event.stopPropagation();
          onStartEdit();
        });
      }
      disposables.add(() => btn.destroy());
      return destroyWith(btn.element);
    }
    return destroyWith(wrap);
  }

  if (editing && canEdit && onMutate) {
    const editor = mountPropertyCellEditor({
      value,
      column,
      propType,
      className,
      valueOptions,
      container: options.container,
      onMutate,
      onCancelEdit,
      onTabMove,
    });
    disposables.add(() => editor.destroy());
    return destroyWith(editor.element);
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
          const mouseEvent = event as MouseEvent | undefined;
          if (
            mouseEvent &&
            (mouseEvent.metaKey || mouseEvent.ctrlKey || mouseEvent.shiftKey)
          ) {
            return;
          }
          onOpenPath(value.path, mouseEvent);
        },
      });
      linkBtn.element.textContent = label;
      disposables.add(() => linkBtn.destroy());
      wrap.appendChild(linkBtn.element);
    } else {
      const span = document.createElement("span");
      span.className =
        "truncate sat-type-compact text-[var(--sat-accent-primary)]";
      span.textContent = label;
      wrap.appendChild(span);
    }
    if (canEdit && onStartEdit && !compact) {
      const editBtn = mountVanillaButton({
        type: "button",
        ariaLabel: `Edit ${column.name}`,
        className:
          "h-4 w-4 shrink-0 p-0 opacity-0 group-hover/cell:opacity-100 focus-visible:opacity-100",
        onClick: (event) => {
          event?.stopPropagation();
          onStartEdit();
        },
      });
      const pencil = createIconSvg("pencil", { size: 10 });
      if (pencil) editBtn.element.appendChild(pencil);
      disposables.add(() => editBtn.destroy());
      wrap.appendChild(editBtn.element);
    }
    return destroyWith(wrap);
  }

  const display = formatCell(value);
  const scalar =
    column.id === "status" && display
      ? (() => {
          const badge = document.createElement("span");
          badge.className = cn(
            "inline-flex h-5 max-w-full items-center truncate rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] px-2 sat-type-compact font-medium leading-none text-[var(--sat-text-primary)]",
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
          span.textContent = display || (compact ? "" : "—");
          return span;
        })();

  if (canEdit && onStartEdit) {
    const btn = mountVanillaButton({
      type: "button",
      ariaLabel: `Edit ${column.name}`,
      className: "inline-flex min-w-0 max-w-full cursor-pointer items-center truncate text-left",
    });
    btn.element.appendChild(scalar);
    if (editOnClick) {
      disposables.addEventListener(btn.element, "click", (event) => {
        event.stopPropagation();
        onStartEdit();
      });
    } else {
      disposables.addEventListener(btn.element, "dblclick", (event) => {
        event.stopPropagation();
        onStartEdit();
      });
    }
    disposables.add(() => btn.destroy());
    return destroyWith(btn.element);
  }

  return destroyWith(scalar);
}
