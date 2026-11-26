import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import { commandService, type CommandPaletteOption, type CommandPaletteStep } from "@workspace/commands";
import { headingText } from "@workspace/editor";
import { resolveActiveController } from "../actions/activeEditor";
import { getSetting, setSetting } from "../../features/settings";
import {
  DEFAULT_DATE_FORMAT,
  DEFAULT_TIME_FORMAT,
  formatDate,
} from "../../features/templates";
import {
  getActiveView,
  onActiveView,
  registerEditorCommands,
  type EditorCommandDef,
} from "./editorCommandContext";

interface NoteHeading {
  name: string;
  from: number;
}

/** Headings come from the one Markdown syntax tree, so ATX and setext agree. */
function noteHeadings(view: EditorView): NoteHeading[] {
  const headings: NoteHeading[] = [];
  // Parse the whole note, not just the viewport: the palette lists headings
  // the user has not scrolled to yet. Fall back to the (partial)
  // tree when the full parse exceeds the budget.
  const tree =
    ensureSyntaxTree(view.state, view.state.doc.length, 1000) ??
    syntaxTree(view.state);
  tree.iterate({
    enter: (node) => {
      if (!/^(ATXHeading[1-6]|SetextHeading[12])$/.test(node.name)) return;
      const raw = view.state.doc.sliceString(node.from, node.to).split(/\r?\n/)[0] ?? "";
      const name = headingText(raw, true);
      if (name) headings.push({ name, from: node.from });
    },
  });
  return headings;
}

function insertAtCursor(text: () => string): () => void {
  return onActiveView((view) => {
    const value = text();
    view.dispatch({ ...view.state.replaceSelection(value), scrollIntoView: true });
    view.focus();
  });
}

function createHeadingPaletteStep(): CommandPaletteStep {
  return {
    id: "editor:jump-to-heading",
    title: "Jump to heading",
    placeholder: "Jump to a heading in this note…",
    emptyText: "No headings in this note.",
    loadItems: (): CommandPaletteOption[] => {
      const view = getActiveView();
      if (!view) return [];
      return noteHeadings(view).map((heading, index) => ({
        id: `${heading.from}:${index}`,
        name: heading.name,
        category: "Heading",
        onSelect: () => {
          const active = getActiveView();
          if (!active) return;
          const from = Math.min(heading.from, active.state.doc.length);
          active.dispatch({
            selection: { anchor: from },
            scrollIntoView: true,
          });
          active.focus();
        },
      }));
    },
  };
}

function toggleEditorSetting(key: "readableLineLength" | "spellcheck"): void {
  setSetting(key, !getSetting(key));
  resolveActiveController()?.syncEditorSettings?.();
}

const commands: EditorCommandDef[] = [
  {
    id: "editor:jump-to-heading",
    name: "Jump to heading",
    category: "Editor",
    allowPreview: true,
    available: () => {
      const view = getActiveView();
      return !!view && noteHeadings(view).length > 0;
    },
    callback: () => {
      commandService.execute("command-palette:open", "editor:jump-to-heading");
    },
  },
  {
    id: "editor:insert-date",
    name: "Insert current date",
    category: "Insert",
    callback: insertAtCursor(() => formatDate(new Date(), DEFAULT_DATE_FORMAT)),
  },
  {
    id: "editor:insert-time",
    name: "Insert current time",
    category: "Insert",
    callback: insertAtCursor(() => formatDate(new Date(), DEFAULT_TIME_FORMAT)),
  },
  {
    id: "editor:toggle-readable-line-length",
    name: "Toggle readable line length",
    category: "Editor",
    allowPreview: true,
    callback: () => toggleEditorSetting("readableLineLength"),
  },
  {
    id: "editor:toggle-spellcheck",
    name: "Toggle spellcheck",
    category: "Editor",
    allowPreview: true,
    callback: () => toggleEditorSetting("spellcheck"),
  },
];

/** Registers navigation, insertion and ergonomics commands for the active editor. */
export function registerEditorNavInsertCommands(): void {
  registerEditorCommands(commands);
  commandService.registerStepProvider("editor:jump-to-heading", createHeadingPaletteStep);
}
