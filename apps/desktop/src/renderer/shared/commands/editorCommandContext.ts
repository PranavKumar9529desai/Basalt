import {
  commandDeclaration,
  type CommandDeclaration,
  type CommandContextMenuConfig,
  type CommandPaletteStep,
} from "@workspace/commands";
import type { EditorView } from "@codemirror/view";
import type React from "react";
import {
  resolveActiveController,
  resolveActiveTab,
} from "../actions/activeEditor";

export function getActiveView(): EditorView | null {
  return resolveActiveController()?.getView() ?? null;
}

interface CommandGuardOptions {
  allowPreview?: boolean;
  allowProperties?: boolean;
  allowFindPanel?: boolean;
}

function isEditorCommandAvailable(options: CommandGuardOptions = {}): boolean {
  const view = getActiveView();
  if (!view) return false;

  const tab = resolveActiveTab();
  if (!options.allowPreview && tab?.viewMode === "reading") return false;

  const activeEl =
    typeof document !== "undefined" ? document.activeElement : null;
  if (!activeEl) return true;

  if (
    activeEl.closest?.(
      '[role="combobox"], [data-palette], [data-command-palette]',
    )
  ) {
    return true;
  }
  if (activeEl.closest?.(".basalt-find"))
    return options.allowFindPanel === true;
  if (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA") {
    return false;
  }
  if (activeEl.closest?.("[data-note-title]")) return false;
  if (activeEl.closest?.(".metadata-container, .cm-frontmatter-widget")) {
    return options.allowProperties === true;
  }
  return true;
}

export function onActiveView(
  action: (view: EditorView, ...args: unknown[]) => void,
): (...args: unknown[]) => void {
  return (...args) => {
    const view = getActiveView();
    if (view) action(view, ...args);
  };
}

export interface EditorCommandDef extends CommandGuardOptions {
  id: string;
  name: string;
  category: string;
  icon?: React.ReactNode;
  callback?: () => void | Promise<void>;
  contextMenu?: CommandContextMenuConfig;
  available?: () => boolean;
  paletteStep?: () => CommandPaletteStep | undefined;
  defaultKeybinding?: string;
  defaultBindings?: readonly { key: string; when?: string }[];
  when?: string;
}

export function editorCommandDeclarations(
  defs: readonly EditorCommandDef[],
): CommandDeclaration[] {
  return defs.map((def) => {
    const {
      allowPreview,
      allowProperties,
      allowFindPanel,
      available,
      callback,
      icon: _icon,
      ...rest
    } = def;
    return commandDeclaration(def.id as CommandDeclaration["id"], {
      ...rest,
      name: def.name,
      category: def.category,
      available: () =>
        (available ? available() : true) &&
        isEditorCommandAvailable({ allowPreview, allowProperties, allowFindPanel }),
      action: callback ?? (() => {}),
    });
  });
}
