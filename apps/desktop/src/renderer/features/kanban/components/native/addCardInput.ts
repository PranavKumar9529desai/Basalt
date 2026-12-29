/**
 * Native "+ Add a card" affordance below a lane's cards: collapsed button
 * swaps to an inline editor; Enter/blur commits, Escape cancels.
 */
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { mountInlineEditor, type InlineEditorHandle } from "./inlineEditor";

const ADD_BUTTON_CLASS =
  "mt-1 flex h-8 w-full shrink-0 items-center justify-start gap-1.5 rounded-[8px] px-2.5 sat-type-compact font-normal text-[var(--sat-text-muted)] transition-colors hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)]";
const ADD_INPUT_CLASS =
  "h-8 w-full rounded-[8px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2.5 sat-type-body text-[var(--sat-text-primary)] outline-hidden placeholder:text-[var(--sat-text-muted)] focus-visible:ring-0";

export interface NativeAddCardInputOptions {
  readonly onAdd: (title: string) => void;
  readonly laneTitle?: string;
}

export interface NativeAddCardInputHandle {
  readonly element: HTMLDivElement;
  update(options: NativeAddCardInputOptions): void;
  destroy(): void;
}

export function mountNativeAddCardInput(
  initial: NativeAddCardInputOptions,
): NativeAddCardInputHandle {
  let current = initial;
  let editing = false;
  let editor: InlineEditorHandle | null = null;

  const root = document.createElement("div");
  root.className = "shrink-0";

  const addBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className: ADD_BUTTON_CLASS,
    onClick: () => startEdit(),
  });
  const plus = document.createElement("span");
  plus.textContent = "+";
  const label = document.createElement("span");
  label.textContent = "Add a card";
  addBtn.element.append(plus, label);
  root.appendChild(addBtn.element);

  const exitEdit = () => {
    editing = false;
    editor?.destroy();
    editor = null;
    root.replaceChildren(addBtn.element);
  };

  const startEdit = () => {
    if (editing) return;
    editing = true;
    const laneTitle = current.laneTitle;
    editor = mountInlineEditor({
      initialValue: "",
      inputLabel: laneTitle
        ? `New card title in "${laneTitle}"`
        : "New card title",
      submitLabel: `Add card to lane "${laneTitle ?? "this lane"}"`,
      inputClassName: ADD_INPUT_CLASS,
      formClassName: "px-2 pb-2",
      placeholder: "Card title…",
      onCommit: (raw) => {
        const title = raw.trim();
        exitEdit();
        if (title) current.onAdd(title);
      },
      onCancel: () => exitEdit(),
    });
    root.replaceChildren(editor.element);
    editor.focus();
  };

  return {
    element: root,
    update(next) {
      current = next;
    },
    destroy() {
      editor?.destroy();
      editor = null;
      addBtn.destroy();
      root.remove();
    },
  };
}
