import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

export interface EditorHostHandle {
  readonly element: HTMLDivElement;
  readonly view: EditorView;
  destroy(): void;
}

export interface MountEditorHostOptions {
  readonly initialState: EditorState;
  readonly onReady?: (view: EditorView) => void;
  readonly className?: string;
}

/**
 * Imperative CodeMirror host — creates one EditorView per leaf mount.
 * Later document swaps run via `view.setState()` on the controller so undo
 * history, cursor, and scroll survive without remounting.
 */
export function mountEditorHost(
  options: MountEditorHostOptions,
): EditorHostHandle {
  const outer = document.createElement("div");
  const extraClass = options.className ? ` ${options.className}` : "";
  outer.className = `flex h-full min-h-0 w-full flex-col bg-[var(--sat-editor-background)]${extraClass}`;

  const parent = document.createElement("div");
  parent.className =
    "relative flex flex-col flex-1 min-h-0 w-full overflow-hidden [&>.cm-editor]:h-full [&>.cm-editor]:w-full [&>.cm-editor]:flex-1";
  outer.append(parent);

  const view = new EditorView({
    state: options.initialState,
    parent,
  });

  options.onReady?.(view);

  let destroyed = false;
  return {
    element: outer,
    view,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      view.destroy();
      outer.remove();
    },
  };
}
