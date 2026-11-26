/**
 * Editor navigation, insertion and ergonomics commands. Registered once at
 * app boot through editorCommands; every command resolves the active view at
 * execution time and goes through the editor focus guard.
 */
import { syntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import { commandService, type CommandPaletteOption, type CommandPaletteStep } from "@workspace/commands";
import { resolveActiveController } from "../actions/activeEditor";
import { getSetting, setSetting } from "../../features/settings";
import { DEFAULT_DATE_FORMAT, formatDate } from "../../features/templates";
import {
  getActiveView,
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
  syntaxTree(view.state).iterate({
    enter: (node) => {
      if (!/^(ATXHeading[1-7]|SetextHeading[12])$/.test(node.name)) return;
      const raw = view.state.doc.sliceString(node.from, node.to).split(/\r?\n/)[0];
      const name = raw
        .replace(/^\s{0,3}#{1,6}\s+/, "")
        .replace(/\s+#+\s*$/, "")
        .trim();
      if (name) headings.push({ name, from: node.from });
    },
  });
  return headings;
}

function insertAtCursor(view: EditorView, text: string): void {
  const selection = view.state.selection.main;
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert: text },
    selection: { anchor: selection.from + text.length },
    scrollIntoView: true,
  });
  view.focus();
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
    callback: () => {
      const view = getActiveView();
      if (view) insertAtCursor(view, formatDate(new Date(), DEFAULT_DATE_FORMAT));
    },
  },
  {
    id: "editor:insert-time",
    name: "Insert current time",
    category: "Insert",
    callback: () => {
      const view = getActiveView();
      if (view) insertAtCursor(view, formatDate(new Date(), "HH:mm"));
    },
  },
  {
    id: "editor:toggle-readable-line-length",
    name: "Toggle readable line length",
    category: "Editor",
    callback: () => toggleEditorSetting("readableLineLength"),
  },
  {
    id: "editor:toggle-spellcheck",
    name: "Toggle spellcheck",
    category: "Editor",
    callback: () => toggleEditorSetting("spellcheck"),
  },
];

export function registerEditorNavInsertCommands(): void {
  registerEditorCommands(commands);
  commandService.registerStepProvider("editor:jump-to-heading", createHeadingPaletteStep);
}
