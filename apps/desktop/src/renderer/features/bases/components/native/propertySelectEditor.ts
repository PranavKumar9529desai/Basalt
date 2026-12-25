/** Native Bases closed-select cell editor with Tab commit and move (ADR-0151). */
import { mountVanillaSelect } from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import { formatCell } from "../../lib/formatCell";
import type { ValueOption } from "../../lib/valueOptions";
import type { BaseCellValue } from "../../types";

export interface NativePropertySelectEditorOptions {
  readonly value: BaseCellValue | undefined;
  readonly columnName: string;
  readonly options: readonly ValueOption[];
  readonly container?: HTMLElement;
  readonly onCommit: (nextValue: string) => void;
  readonly onTabMove?: (direction: 1 | -1, nextValue: string) => void;
  readonly onCancel: () => void;
}

export interface NativePropertySelectHandle {
  readonly element: HTMLElement;
  readonly trigger: HTMLButtonElement;
  focus(): void;
  destroy(): void;
}

export function mountPropertySelectEditor(
  options: NativePropertySelectEditorOptions,
): NativePropertySelectHandle {
  const disposables = new DisposableStore();
  let finished = false;
  let draft = formatCell(options.value);

  const select = mountVanillaSelect({
    ariaLabel: `Edit ${options.columnName}`,
    value: draft || null,
    defaultOpen: false,
    container: options.container,
    triggerClassName:
      "h-6 w-full cursor-pointer rounded-none border-0 bg-transparent px-0 py-0 sat-type-compact text-[var(--sat-text-primary)] outline-none hover:bg-transparent focus:ring-0",
    items: options.options.map((option) => ({
      value: option.value,
      label: option.label,
    })),
    onValueChange: (next) => {
      if (finished || next === null) return;
      finished = true;
      draft = next;
      options.onCommit(next);
    },
    onOpenChange: (nextOpen) => {
      if (!nextOpen && !finished) {
        finished = true;
        options.onCancel();
      }
    },
  });

  const handleTab = (event: Event) => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key !== "Tab" || finished) return;
    keyEvent.preventDefault();
    keyEvent.stopPropagation();
    const state = select.instance.get() as { highlighted?: string | null };
    const nextValue = state.highlighted ?? draft;
    finished = true;
    if (options.onTabMove) options.onTabMove(keyEvent.shiftKey ? -1 : 1, nextValue);
    else options.onCommit(nextValue);
  };

  const trigger = select.trigger;
  disposables.addEventListener(trigger, "keydown", handleTab);
  disposables.addEventListener(trigger, "click", (event) =>
    event.stopPropagation(),
  );

  const containerEl = options.container ?? document.body;
  let guardedContent: HTMLElement | null = null;
  const guardContent = () => {
    const content = select.content;
    if (!content || content === guardedContent) return;
    guardedContent = content;
    disposables.addEventListener(content, "keydown", handleTab, true);
    disposables.addEventListener(content, "click", (event) =>
      event.stopPropagation(),
    );
  };
  const observer = new MutationObserver(() => guardContent());
  observer.observe(containerEl, { childList: true });
  disposables.add(() => observer.disconnect());
  select.setOpen(true);
  guardContent();
  disposables.add(() => select.destroy());

  return {
    element: trigger,
    trigger,
    focus() {
      trigger.focus();
    },
    destroy() {
      finished = true;
      disposables.dispose();
    },
  };
}
