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
 * composition root, never from a feature. It imports features/editor +
 * features/tabs through shared/activeEditor, so it lives in shared/.
 *
 * ADR-031 §3 seam: editor-scoped commands live here; the Format/Paragraph and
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
  IconClipboard,
  IconCopy,
  IconReplace,
  IconScissors,
  IconSearch,
  IconSelectAll,
} from "@tabler/icons-react";
import { commandService } from "@workspace/commands";
import { keybindingService } from "@workspace/keybindings";
import {
  FORMAT_PASTE_MARKER,
  RGBA_PASTE_DIMS_TYPE,
  SOURCE_URL_PASTE_MARKER,
} from "@workspace/editor/paste-extension";
import { useRenameSignalStore } from "../../features/editor";
import { getSetting, setSetting } from "../../features/settings";
import { resolveActiveController, resolveActiveTab } from "../actions/activeEditor";
import { clipboardService } from "../services/clipboardService";
import {
  getActiveView,
  registerEditorCommands,
  type EditorCommandDef,
} from "./editorCommandContext";
import { registerEditorFormatCommands } from "./editorFormatCommands";
import { registerEditorInsertCommands } from "./editorInsertCommands";
import { registerEditorLinkCommands } from "./editorLinkCommands";
import { registerEditorMenuLayout } from "./editorMenuLayout";

/** Route the OS clipboard through the CM6 paste pipeline (pasteExtension).
 *  Builds a DataTransfer from the clipboard and dispatches a synthetic paste
 *  event on the focused editor. The command palette steals focus, so the OS
 *  will never deliver a native paste here; feeding the same handler keeps
 *  image/HTML/file/URL behavior identical to a real Ctrl+V. `format` toggles
 *  the terminal→markdown reconstruction pass (Cmd/Ctrl+Shift+V, ADR-047). */
async function routePaste(format: boolean): Promise<void> {
  const view = getActiveView();
  if (!view) return;
  const controller = resolveActiveController();
  const dt = new DataTransfer();
  // Read every flavour + the image independently: an image-only clipboard (OS
  // screenshot) has no text, and either read may fail — one failure must never
  // abort the other or surface as an unhandled rejection.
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
  // so both must ride the synthetic event (it never awaits inside the DOM
  // handler; the Rust conversion happens after preventDefault).
  if (payload?.html) dt.setData("text/html", payload.html);
  if (payload?.sourceUrl) dt.setData(SOURCE_URL_PASTE_MARKER, payload.sourceUrl);
  if (format) dt.setData(FORMAT_PASTE_MARKER, "1");
  if (image) {
    dt.items.add(
      new File([image.data as unknown as BlobPart], "pasted-image.png", {
        type: "image/png",
      }),
    );
    // Plugin path (Linux): raw RGBA pixels — ride the dimensions out of band
    // so the save boundary can re-encode a real PNG.
    if (image.kind === "rgba") {
      dt.setData(
        RGBA_PASTE_DIMS_TYPE,
        JSON.stringify({ width: image.width, height: image.height }),
      );
    }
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
  const text = await clipboardService.readText();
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
  if (tab) useRenameSignalStore.getState().request(tab.id);
}

commandService.registerCommand("editor:save", saveActiveFile);
commandService.registerCommand("note:rename", renameActiveNote);

// Keep actions registered for backward compatibility
keybindingService.registerAction("saveActiveFile", saveActiveFile);
keybindingService.registerAction("renameActiveNote", renameActiveNote);

const editorCommands: EditorCommandDef[] = [
  {
    id: "editor:search-selection",
    allowPreview: true,
    name: "Search for selection",
    category: "Editor",
    icon: <IconSearch size={16} />,
    callback: () => {
      const view = getActiveView();
      if (view) void commandService.execute("search:open", searchQueryAt(view));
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
    allowPreview: true,
    allowFindPanel: true,
    name: "Find…",
    category: "Editor",
    icon: <IconSearch size={16} />,
    callback: () => {
      const view = getActiveView();
      if (view) openFind(view, "find");
    },
  },
  {
    id: "editor:replace",
    allowFindPanel: true,
    name: "Replace…",
    category: "Editor",
    icon: <IconReplace size={16} />,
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
      setSetting("showLineNumbers", !getSetting("showLineNumbers"));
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
    name: "Cut",
    category: "Editor",
    icon: <IconScissors size={16} />,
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
    allowPreview: true,
    name: "Copy",
    category: "Editor",
    icon: <IconCopy size={16} />,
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
    name: "Paste",
    category: "Editor",
    icon: <IconClipboard size={16} />,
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
    name: "Paste as formatted text",
    category: "Editor",
    icon: <IconClipboard size={16} />,
    callback: async () => {
      await routePaste(true);
    },
  },
  {
    id: "editor:paste-plain",
    name: "Paste as plain text",
    category: "Editor",
    icon: <IconClipboard size={16} />,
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
    allowPreview: true,
    name: "Select all",
    category: "Editor",
    icon: <IconSelectAll size={16} />,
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
    name: "Delete line",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) deleteLine(view);
    },
  },
  {
    id: "editor:duplicate-line-up",
    name: "Duplicate line up",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) copyLineUp(view);
    },
  },
  {
    id: "editor:duplicate-line-down",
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
    name: "Select next occurrence",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) selectNextOccurrence(view);
    },
  },
  {
    id: "editor:select-all-occurrences",
    name: "Select all occurrences",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) selectSelectionMatches(view);
    },
  },
  {
    id: "editor:toggle-comment",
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
];

registerEditorMenuLayout();
registerEditorLinkCommands();
registerEditorCommands(editorCommands);
registerEditorFormatCommands();
registerEditorInsertCommands();
