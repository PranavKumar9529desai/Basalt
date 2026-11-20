/**
 * Shared plumbing for editor command tables: the active CodeMirror view, the
 * focus-chain guard, and the one registration path that applies it.
 */
import {
  commandService,
  type CommandContextMenuConfig,
} from "@workspace/commands";
import type { EditorView } from "@codemirror/view";
import type React from "react";
import {
  resolveActiveController,
  resolveActiveTab,
} from "../actions/activeEditor";

/** The active pane's live CodeMirror view, or null when no editor is active. */
export function getActiveView(): EditorView | null {
  return resolveActiveController()?.getView() ?? null;
}

interface CommandGuardOptions {
  /** Available in reading (preview) mode. */
  allowPreview?: boolean;
  /** Available while the Properties editor has focus (Obsidian's
   *  `allowProperties`); the command owns the metadata-editor branch. */
  allowProperties?: boolean;
  /** Available while the find panel has focus (its own commands only). */
  allowFindPanel?: boolean;
}

/**
 * The one editor-command guard (Obsidian's `checkCallback` focus chain).
 * `CommandService.getCommands()`/`execute()` already filter on it, so a
 * guarded command disappears from the palette instead of no-opping.
 */
function isEditorCommandAvailable(
  options: CommandGuardOptions = {},
  checking = true,
): boolean {
  const view = getActiveView();
  if (!view) return false;

  const tab = resolveActiveTab();
  if (!options.allowPreview && tab?.viewMode === "reading") return false;

  // When checking for availability (e.g. Command Palette listing),
  // presence of an active editor view is sufficient.
  if (checking) return true;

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

export function onActiveView(action: (view: EditorView) => void): () => void {
  return () => {
    const view = getActiveView();
    if (view) action(view);
  };
}

export interface EditorCommandDef extends CommandGuardOptions {
  id: string;
  name: string;
  category: string;
  icon?: React.ReactNode;
  callback?: () => void | Promise<void>;
  contextMenu?: CommandContextMenuConfig;
  /** Command-specific gate, evaluated in addition to the focus guard. */
  available?: () => boolean;
}

/** Registers a whole table with the editor guard attached. */
export function registerEditorCommands(defs: EditorCommandDef[]): void {
  for (const def of defs) {
    const { allowPreview, allowProperties, allowFindPanel, available, ...command } =
      def;
    commandService.register({
      ...command,
      checkCallback: (checking = true) => {
        if (available && !available()) return false;
        return isEditorCommandAvailable(
          { allowPreview, allowProperties, allowFindPanel },
          checking,
        );
      },
    });
  }
}
