/**
 * Native trailing "+ New lane" column: collapsed button swaps to an inline
 * lane title editor; Enter/blur commits, Escape cancels.
 */
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { mountInlineEditor, type InlineEditorHandle } from "./inlineEditor";

const ADD_LANE_BUTTON_CLASS =
  "h-8 justify-start gap-1 sat-type-body font-normal text-[var(--sat-text-primary)] hover:bg-transparent";
const ADD_LANE_INPUT_CLASS =
  "h-7 w-full rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-body text-[var(--sat-text-primary)] outline-hidden placeholder:text-[var(--sat-text-secondary)] focus-visible:ring-0";

export interface NativeAddLaneOptions {
  readonly onAdd: (title: string) => void;
  readonly laneWidth: number;
}

export interface NativeAddLaneHandle {
  readonly element: HTMLDivElement;
  update(options: NativeAddLaneOptions): void;
  destroy(): void;
}

export function mountNativeAddLane(
  initial: NativeAddLaneOptions,
): NativeAddLaneHandle {
  let current = initial;
  let editing = false;
  let editor: InlineEditorHandle | null = null;

  const root = document.createElement("div");
  root.className =
    "flex h-full shrink-0 items-start justify-center border-r border-t border-[var(--sat-layout-border)] p-2";
  root.style.width = `${initial.laneWidth}px`;

  const addBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className: ADD_LANE_BUTTON_CLASS,
    onClick: () => startEdit(),
  });
  const plus = document.createElement("span");
  plus.className = "text-[var(--sat-accent-primary)]";
  plus.textContent = "+";
  const label = document.createElement("span");
  label.textContent = "New lane";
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
    editor = mountInlineEditor({
      initialValue: "",
      inputLabel: "New lane title",
      submitLabel: "Add lane",
      inputClassName: ADD_LANE_INPUT_CLASS,
      formClassName: "flex min-w-0 flex-1",
      placeholder: "Lane title…",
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
      root.style.width = `${next.laneWidth}px`;
    },
    destroy() {
      editor?.destroy();
      editor = null;
      addBtn.destroy();
      root.remove();
    },
  };
}
