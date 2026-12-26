/**
 * editorCommands — app-level registrations for editor-scoped commands and
 * actions.
 *
 * Architecture: These used to be registered per mounted pane (useEditor /
 * useEditorCommands), so with split panes the same global command id was
 * registered N times ("Overwriting" warnings) and each closure captured one
 * pane's editor. VS Code model instead: register ONCE, at app boot, and
 * resolve the ACTIVE editor at execution time via shared/activeEditor.
 *
 * This module is imported for its side effects from `app-shell/` — the
 * composition root, outside features. It imports features/editor
 * through shared/activeEditor, so it lives in shared/.
 *
 * ADR-043 §3 seam: editor-scoped commands live here; the Format/Paragraph and
 * Insert tables live in sibling modules, rich-table commands in
 * tableCommands.tsx, dev/benchmark harnesses in devBenchmarks.ts.
 */
import {
  copyLineDown,
  copyLineUp,
  deleteLine,
  insertBlankLine,
  selectAll,
  selectParentSyntax,
  toggleComment,
} from "@codemirror/commands";
import {
  selectNextOccurrence,
  selectSelectionMatches,
} from "@codemirror/search";
import { unfoldAll } from "@codemirror/language";
import { openFind } from "@workspace/editor/find-commands";
import {
  foldAllTargets,
  openComposerSession,
  searchQueryAt,
  TASK_INSERT_FLOW_ID,
  type ContextMenuState,
} from "@workspace/editor";
import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands/pure";
import { getActiveClipboard, getActiveCommands } from "../actions/activeServices";
import { imageExtensionForMime } from "@workspace/platform";
import {
  FORMAT_PASTE_MARKER,
  SOURCE_URL_PASTE_MARKER,
} from "@workspace/editor/paste-extension";
import { getHostPresentation } from "../app/hostPresentation";
import { getVaultPresentation } from "../app/vaultPresentation";
import {
  resolveActiveController,
  resolveActiveTab,
} from "../actions/activeEditor";
import {
  editorCommandDeclarations,
  getActiveView,
  type EditorCommandDef,
} from "./editorCommandContext";
import { editorFoldLineCommandDeclarations } from "./editorFoldLineCommands";
import { editorFormatCommandDeclarations } from "./editorFormatCommands";
import { editorInsertCommandDeclarations } from "./editorInsertCommands";
import { editorLinkCommandDeclarations } from "./editorLinkCommands";
import { editorNavInsertCommandDeclarations } from "./editorNavInsertCommands";

/** Route the OS clipboard through the CM6 paste pipeline (pasteExtension).
 *  Builds a DataTransfer from the clipboard and dispatches a synthetic paste
 *  event on the focused editor. The command palette steals focus, so the OS
 *  cannot deliver a native paste here; feeding the same handler keeps
 *  image/HTML/file/URL behavior identical to a real Ctrl+V. `format` toggles
 *  the terminal→markdown reconstruction pass (Cmd/Ctrl+Shift+V, ADR-105). */
async function routePaste(format: boolean): Promise<void> {
  const view = getActiveView();
  if (!view) return;
  const controller = resolveActiveController();
  const dt = new DataTransfer();
  // Read every flavour + the image independently: an image-only clipboard (OS
  // screenshot) has no text, and either read may fail — one failure cannot
  // abort the other or surface as an unhandled rejection.
  const clipboardService = getActiveClipboard();
  if (!clipboardService) return;
  const [payloadRes, imageRes] = await Promise.allSettled([
    clipboardService.readPayload(),
    clipboardService.readImage(),
  ]);
  const payload = payloadRes.status === "fulfilled" ? payloadRes.value : null;
  const image = imageRes.status === "fulfilled" ? imageRes.value : null;
  // Without the host payload there is no rich flavour; plain text still pastes.
  const text = payload ? payload.plain : await clipboardService.readText();
  if (!payload) {
    controller?.io.setStatus("Rich paste unavailable — pasted as plain text.");
  } else if (payload.truncated) {
    controller?.io.setStatus(
      "Clipboard content was too large to convert — pasted as plain text.",
    );
  }
  if (text) dt.setData("text/plain", text);
  // The CM6 handler reads the html flavour and the source URL synchronously,
  // so both are carried by the synthetic event (it does not await inside the DOM
  // handler; the Rust conversion happens after preventDefault).
  if (payload?.html) dt.setData("text/html", payload.html);
  if (payload?.sourceUrl)
    dt.setData(SOURCE_URL_PASTE_MARKER, payload.sourceUrl);
  if (format) dt.setData(FORMAT_PASTE_MARKER, "1");
  if (image) {
    dt.items.add(
      new File(
        [image.data as unknown as BlobPart],
        `pasted-image.${imageExtensionForMime(image.mime)}`,
        {
          type: image.mime,
        },
      ),
    );
  }
  if (!text && !payload?.html && !image) return;
  view.focus();
  view.contentDOM.dispatchEvent(
    new ClipboardEvent("paste", {
      clipboardData: dt,
      bubbles: true,
      cancelable: true,
    }),
  );
}

/** Paste without markdown reconstruction: the clipboard's plain text only. */
async function pasteAsPlainText(): Promise<void> {
  const view = getActiveView();
  if (!view) return;
  const text = await getActiveClipboard()?.readText();
  if (!text) return;
  view.focus();
  view.dispatch(view.state.replaceSelection(text));
}

export function saveActiveFile(): void {
  const controller = resolveActiveController();
  const tab = controller?.activeTab();
  if (controller && tab) {
    void controller.saveTab(tab.id);
  } else {
    window.dispatchEvent(new CustomEvent("basalt:save-active"));
  }
}

export function renameActiveNote(): void {
  const tab = resolveActiveTab();
  if (tab) getVaultPresentation().renameSignal.getState().request(tab.id);
}

const editorCommands: readonly EditorCommandDef[] = Object.freeze([
  {
    id: "editor:search-selection",
    allowPreview: true,
    name: "Search for selection",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) void getActiveCommands()?.execute("search:open", searchQueryAt(view));
    },
    contextMenu: {
      group: "editor",
      order: 1,
      labelFor: (ctx: ContextMenuState) => `Search for "${ctx.searchQuery}"`,
      when: (ctx: ContextMenuState) => ctx.searchQuery.length > 0,
    },
  },
  {
    id: "editor:find",
    defaultKeybinding: "CmdOrCtrl+F",
    when: "editorFocused",
    allowPreview: true,
    allowFindPanel: true,
    name: "Find…",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) openFind(view, "find");
    },
  },
  {
    id: "editor:replace",
    defaultKeybinding: "CmdOrCtrl+H",
    when: "editorFocused",
    allowFindPanel: true,
    name: "Replace…",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (!view) return;
      openFind(view, "replace");
    },
  },
  {
    id: "editor:toggle-line-numbers",
    name: "Toggle line numbers",
    category: "Editor",
    callback: () => {
      const settingsData = getHostPresentation().settingsData;
      settingsData.set("showLineNumbers", !settingsData.get("showLineNumbers"));
      // Apply immediately even if the settings subscription has not fired yet
      // (palette commands mutate the store outside the editor's render path).
      resolveActiveController()?.syncEditorSettings?.();
    },
  },
  {
    id: "editor:insert-block-id",
    name: "Insert block id",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (!view) return;
      const line = view.state.doc.lineAt(view.state.selection.main.head);
      if (/(?:^|\s)\^[A-Za-z][A-Za-z0-9-]*\s*$/.test(line.text)) return;
      const doc = view.state.doc.toString();
      let id = "";
      for (let i = 0; i < 10; i++) {
        const candidate = Math.random().toString(36).slice(2, 8);
        if (!doc.includes(`^${candidate}`)) {
          id = candidate;
          break;
        }
      }
      if (!id) return;
      const insert = `${line.text.endsWith(" ") ? "" : " "}^${id}`;
      view.dispatch({
        changes: { from: line.to, insert },
        selection: { anchor: line.to + insert.length },
      });
    },
  },
  {
    id: "editor:fold-all",
    name: "Fold all",
    category: "Editor",
    allowPreview: true,
    callback: () => {
      const view = getActiveView();
      if (view) foldAllTargets(view);
    },
  },
  {
    id: "editor:unfold-all",
    name: "Unfold all",
    category: "Editor",
    allowPreview: true,
    callback: () => {
      const view = getActiveView();
      if (view) unfoldAll(view);
    },
  },
  {
    id: "editor:toggle-source-mode",
    name: "Toggle source mode",
    category: "Editor",
    callback: () => {
      resolveActiveController()?.toggleSourceMode();
    },
  },
  {
    id: "editor:cut",
    defaultKeybinding: "CmdOrCtrl+X",
    when: "editorFocused",
    name: "Cut",
    category: "Editor",
    callback: () => {
      document.execCommand("cut");
    },
    contextMenu: {
      group: "clipboard",
      order: 1,
      when: (ctx: ContextMenuState) => !ctx.isReadOnly,
      disabled: (ctx: ContextMenuState) => !ctx.selection.hasSelection,
    },
  },
  {
    id: "editor:copy",
    defaultKeybinding: "CmdOrCtrl+C",
    when: "editorFocused",
    allowPreview: true,
    name: "Copy",
    category: "Editor",
    callback: () => {
      document.execCommand("copy");
    },
    contextMenu: {
      group: "clipboard",
      order: 2,
      disabled: (ctx: ContextMenuState) => !ctx.selection.hasSelection,
    },
  },
  {
    id: "editor:paste",
    defaultKeybinding: "CmdOrCtrl+V",
    when: "editorFocused",
    name: "Paste",
    category: "Editor",
    callback: async () => {
      await routePaste(false);
    },
    contextMenu: {
      group: "clipboard",
      order: 3,
      when: (ctx: ContextMenuState) => !ctx.isReadOnly,
    },
  },
  {
    id: "editor:paste-formatted",
    defaultKeybinding: "CmdOrCtrl+Shift+V",
    when: "editorFocused",
    name: "Paste as formatted text",
    category: "Editor",
    callback: async () => {
      await routePaste(true);
    },
  },
  {
    id: "editor:paste-plain",
    name: "Paste as plain text",
    category: "Editor",
    callback: async () => {
      await pasteAsPlainText();
    },
    contextMenu: {
      group: "clipboard",
      order: 4,
      when: (ctx: ContextMenuState) => !ctx.isReadOnly,
    },
  },
  {
    id: "editor:select-all",
    defaultKeybinding: "CmdOrCtrl+A",
    when: "editorFocused",
    allowPreview: true,
    name: "Select all",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) selectAll(view);
    },
    contextMenu: {
      group: "clipboard",
      order: 5,
    },
  },
  {
    id: "editor:delete-line",
    defaultKeybinding: "CmdOrCtrl+Shift+K",
    when: "editorFocused",
    name: "Delete line",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) deleteLine(view);
    },
  },
  {
    id: "editor:duplicate-line-up",
    defaultKeybinding: "Shift+Alt+ArrowUp",
    when: "editorFocused",
    name: "Duplicate line up",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) copyLineUp(view);
    },
  },
  {
    id: "editor:duplicate-line-down",
    defaultKeybinding: "Shift+Alt+ArrowDown",
    when: "editorFocused",
    name: "Duplicate line down",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) copyLineDown(view);
    },
  },
  {
    id: "editor:insert-line-below",
    name: "Insert line below",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) insertBlankLine(view);
    },
  },
  {
    id: "editor:select-parent-syntax",
    name: "Expand selection",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) selectParentSyntax(view);
    },
  },
  {
    id: "editor:select-next-occurrence",
    defaultKeybinding: "CmdOrCtrl+D",
    when: "editorFocused",
    name: "Select next occurrence",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) selectNextOccurrence(view);
    },
  },
  {
    id: "editor:select-all-occurrences",
    defaultKeybinding: "CmdOrCtrl+Shift+L",
    when: "editorFocused",
    name: "Select all occurrences",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) selectSelectionMatches(view);
    },
  },
  {
    id: "editor:toggle-comment",
    defaultKeybinding: "CmdOrCtrl+/",
    when: "editorFocused",
    name: "Toggle line comment",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) toggleComment(view);
    },
  },
  {
    id: "editor:insert-task",
    name: "Insert task with date, priority and repeat",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) openComposerSession(view, TASK_INSERT_FLOW_ID);
    },
  },
]);

export function editorCommandDeclarationsAll(): CommandDeclaration[] {
  return [
    commandDeclaration("editor:save", {
      available: () => true,
      action: saveActiveFile,
      defaultKeybinding: "CmdOrCtrl+S",
    }),
    commandDeclaration("note:rename", {
      available: () => true,
      action: renameActiveNote,
      defaultKeybinding: "F2",
    }),
    ...editorCommandDeclarations(editorCommands),
    ...editorFoldLineCommandDeclarations(),
    ...editorFormatCommandDeclarations(),
    ...editorInsertCommandDeclarations(),
    ...editorLinkCommandDeclarations(),
    ...editorNavInsertCommandDeclarations(),
  ];
}
