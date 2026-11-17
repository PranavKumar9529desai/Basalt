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
 * ADR-031 §3 seam: editor-scoped commands live here; rich-table commands in
 * tableCommands.tsx; dev/benchmark harnesses in devBenchmarks.ts.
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
import type { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { ensureSyntaxTree, syntaxTree, unfoldAll } from "@codemirror/language";
import { openFind } from "@workspace/editor/find-commands";
import {
  foldAllTargets,
  HIGHLIGHT_COLORS,
  openComposerSession,
  TASK_INSERT_FLOW_ID,
} from "@workspace/editor";
import { targetFromWikiLinkNode } from "@workspace/editor/wiki-links";
import {
  IconBold,
  IconClipboard,
  IconCode,
  IconCopy,
  IconEraser,
  IconExternalLink,
  IconH1,
  IconH2,
  IconH3,
  IconHighlight,
  IconItalic,
  IconLink,
  IconReplace,
  IconScissors,
  IconSearch,
  IconSelectAll,
  IconStrikethrough,
} from "@tabler/icons-react";
import {
  clearFormatting,
  formatBold,
  formatCode,
  formatHighlight,
  formatItalic,
  formatStrikethrough,
} from "@workspace/editor/formatting";
import {
  commandService,
  type CommandContextMenuConfig,
  type ContextSubmenuDefinition,
} from "@workspace/commands";
import { type ContextMenuState } from "@workspace/editor";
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
import type { LeafMode } from "@workspace/utils";

/** The active pane's live CodeMirror view, or null when no editor is active. */
export function getActiveView(): EditorView | null {
  return resolveActiveController()?.getView() ?? null;
}
function followLinkUnderCursor(mode: LeafMode = "current"): boolean {
  const controller = resolveActiveController();
  const view = controller?.getView();
  if (!controller || !view) return false;
  const head = view.state.selection.main.head;
  const tree =
    ensureSyntaxTree(view.state, view.state.doc.length, 1000) ??
    syntaxTree(view.state);
  let node: SyntaxNode | null = tree.resolveInner(head, 1);
  while (node) {
    if (node.name === "WikiLink") {
      const text = targetFromWikiLinkNode(view.state, node);
      if (text) {
        controller.handleOpenLink(text, { mode });
        return true;
      }
      break;
    }
    if (node.name === "Link") {
      const urlNode = node.getChild("URL");
      const url = urlNode ? view.state.sliceDoc(urlNode.from, urlNode.to) : "";
      if (url) {
        if (url.startsWith("http://") || url.startsWith("https://")) {
          controller.openExternalLink(url);
        } else {
          controller.handleOpenLink(url, { mode });
        }
        return true;
      }
      break;
    }
    if (node.name === "URL" || node.name === "Autolink") {
      const url = view.state.sliceDoc(node.from, node.to);
      if (url) {
        if (url.startsWith("http://") || url.startsWith("https://")) {
          controller.openExternalLink(url);
        } else {
          controller.handleOpenLink(url, { mode });
        }
        return true;
      }
      break;
    }
    node = node.parent;
  }
  return false;
}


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
interface CommandGuardOptions {
  /** Available in reading (preview) mode. */
  allowPreview?: boolean;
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

  if (activeEl.closest?.('[role="combobox"], [data-palette], [data-command-palette]')) {
    return true;
  }
  if (activeEl.closest?.(".basalt-find")) return options.allowFindPanel === true;
  if (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA") {
    return false;
  }
  if (activeEl.closest?.("[data-note-title]")) return false;
  if (activeEl.closest?.(".metadata-container, .cm-frontmatter-widget")) {
    return false;
  }
  return true;
}

function isEditorEditable(): boolean {
  return isEditorCommandAvailable();
}


function wrapSelection(view: EditorView, prefix: string, suffix = prefix) {
  if (!isEditorEditable()) return;
  const { from, to } = view.state.selection.main;
  const selectedText = view.state.sliceDoc(from, to);

  if (
    selectedText.startsWith(prefix) &&
    selectedText.endsWith(suffix) &&
    selectedText.length >= prefix.length + suffix.length
  ) {
    view.dispatch({
      changes: {
        from,
        to,
        insert: selectedText.slice(prefix.length, -suffix.length),
      },
      selection: {
        anchor: from,
        head: from + (selectedText.length - prefix.length - suffix.length),
      },
    });
  } else {
    view.dispatch({
      changes: {
        from,
        to,
        insert: `${prefix}${selectedText}${suffix}`,
      },
      selection: {
        anchor: from + prefix.length,
        head: to + prefix.length,
      },
    });
  }
  view.focus();
}

function applyToLineStart(view: EditorView, prefix: string) {
  if (!isEditorEditable()) return;
  const { from } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);

  if (line.text.startsWith(prefix)) {
    view.dispatch({
      changes: {
        from: line.from,
        to: line.from + prefix.length,
        insert: "",
      },
    });
  } else {
    view.dispatch({
      changes: {
        from: line.from,
        to: line.from,
        insert: prefix,
      },
    });
  }
  view.focus();
}
function toggleBlockquote(view: EditorView) {
  if (!isEditorEditable()) return;
  const { doc, selection } = view.state;
  const changes: Array<{ from: number; to?: number; insert: string }> = [];

  for (const range of selection.ranges) {
    const startLine = doc.lineAt(range.from).number;
    const endLine = doc.lineAt(range.to).number;

    let allQuoted = true;
    for (let l = startLine; l <= endLine; l++) {
      if (!/^>\s?/.test(doc.line(l).text)) {
        allQuoted = false;
        break;
      }
    }

    for (let l = startLine; l <= endLine; l++) {
      const line = doc.line(l);
      if (allQuoted) {
        const match = line.text.match(/^>\s?/);
        if (match) {
          changes.push({ from: line.from, to: line.from + match[0].length, insert: "" });
        }
      } else {
        changes.push({ from: line.from, insert: "> " });
      }
    }
  }

  if (changes.length > 0) {
    view.dispatch({ changes, scrollIntoView: true, userEvent: "format.blockquote" });
  }
  view.focus();
}


interface EditorCommandDef extends CommandGuardOptions {
  id: string;
  name: string;
  category: string;
  icon?: React.ReactNode;
  callback?: () => void | Promise<void>;
  contextMenu?: CommandContextMenuConfig;
  contextSubmenus?: ContextSubmenuDefinition[];
}

/** Color commands come from the editor's canonical palette, so the command
 *  menu, the toolbar and the `==` picker can never drift apart. The row label
 *  is the bare color word: the submenu title already says "Highlight". */
const highlightColorCommands: EditorCommandDef[] = HIGHLIGHT_COLORS.map(
  (color): EditorCommandDef => ({
    id: `editor:highlight-${color.id}`,
    name: `Highlight: ${color.label}`,
    category: "Format",
    icon: (
      <span
        className="inline-block size-3.5 rounded-full"
        style={{
          backgroundColor: color.swatch || "transparent",
          boxShadow: color.swatch
            ? "none"
            : "inset 0 0 0 1px var(--sat-layout-border)",
        }}
      />
    ),
    contextMenu: {
      group: "format",
      submenu: "highlight",
      label: color.label,
    },
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) formatHighlight(view, color.id);
    },
  }),
);

const editorCommands: EditorCommandDef[] = [
  {
    id: "editor:bold",
    name: "Bold",
    category: "Format",
    icon: <IconBold size={16} />,
    contextMenu: { group: "format" },
    contextSubmenus: [{ id: "highlight", title: "Highlight" }],
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) formatBold(view);
    },
  },
  {
    id: "editor:italic",
    name: "Italic",
    category: "Format",
    icon: <IconItalic size={16} />,
    contextMenu: { group: "format" },
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) formatItalic(view);
    },
  },
  {
    id: "editor:strikethrough",
    name: "Strikethrough",
    category: "Format",
    icon: <IconStrikethrough size={16} />,
    contextMenu: { group: "format" },
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) formatStrikethrough(view);
    },
  },
  {
    id: "editor:code",
    name: "Code",
    category: "Format",
    icon: <IconCode size={16} />,
    contextMenu: { group: "format" },
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) formatCode(view);
    },
  },
  {
    id: "editor:highlight",
    name: "Highlight",
    category: "Format",
    icon: <IconHighlight size={16} />,
    // Not a context-menu row: the "Highlight" submenu already lists the
    // colors, and a bare toggle beside them was a second, non-color entry.
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) formatHighlight(view);
    },
  },
  ...highlightColorCommands,
  {
    id: "editor:clear-formatting",
    name: "Clear formatting",
    category: "Format",
    icon: <IconEraser size={16} />,
    contextMenu: { group: "format" },
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) clearFormatting(view);
    },
  },
  {
    id: "editor:link",
    name: "WikiLink",
    category: "Editor",
    icon: <IconLink size={16} />,
    callback: () => {
      const view = getActiveView();
      if (view) wrapSelection(view, "[[", "]]");
    },
    contextMenu: {
      group: "selection",
      order: 1,
      when: (ctx: ContextMenuState) => ctx.selection.hasSelection && !ctx.isReadOnly,
    },
  },
  {
    id: "editor:external-link",
    name: "External Link",
    category: "Editor",
    icon: <IconExternalLink size={16} />,
    callback: () => {
      const view = getActiveView();
      if (view) wrapSelection(view, "[", "](url)");
    },
    contextMenu: {
      group: "selection",
      order: 2,
      when: (ctx: ContextMenuState) => ctx.selection.hasSelection && !ctx.isReadOnly,
    },
  },
  {
    id: "editor:follow-link",
    allowPreview: true,
    name: "Follow link under cursor",
    category: "Editor",
    icon: <IconLink size={16} />,
    callback: () => {
      followLinkUnderCursor();
    },
    contextMenu: {
      group: "navigation",
      order: 1,
      when: (ctx: ContextMenuState) => Boolean(ctx.link),
    },
  },
  {
    id: "editor:open-link-in-new-tab",
    allowPreview: true,
    name: "Open link under cursor in new tab",
    category: "Editor",
    icon: <IconExternalLink size={16} />,
    callback: () => {
      followLinkUnderCursor("tab");
    },
    contextMenu: {
      group: "navigation",
      order: 2,
      when: (ctx: ContextMenuState) => Boolean(ctx.link),
    },
  },
  {
    id: "editor:open-link-in-new-split",
    allowPreview: true,
    name: "Open link under cursor in new split",
    category: "Editor",
    icon: <IconExternalLink size={16} />,
    callback: () => {
      followLinkUnderCursor("split");
    },
    contextMenu: {
      group: "navigation",
      order: 3,
      when: (ctx: ContextMenuState) => Boolean(ctx.link),
    },
  },
  {
    id: "editor:h1",
    name: "Heading 1",
    category: "Format",
    icon: <IconH1 size={16} />,
    callback: () => {
      const view = getActiveView();
      if (view) applyToLineStart(view, "# ");
    },
  },
  {
    id: "editor:h2",
    name: "Heading 2",
    category: "Format",
    icon: <IconH2 size={16} />,
    callback: () => {
      const view = getActiveView();
      if (view) applyToLineStart(view, "## ");
    },
  },
  {
    id: "editor:h3",
    name: "Heading 3",
    category: "Format",
    icon: <IconH3 size={16} />,
    callback: () => {
      const view = getActiveView();
      if (view) applyToLineStart(view, "### ");
    },
  },
  {
    id: "editor:find",
    allowPreview: true,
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
      when: (ctx: ContextMenuState) => ctx.selection.hasSelection && !ctx.isReadOnly,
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
      when: (ctx: ContextMenuState) => ctx.selection.hasSelection,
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
    contextMenu: {
      group: "clipboard",
      order: 4,
      when: (ctx: ContextMenuState) => !ctx.isReadOnly,
    },
  },
  {
    id: "editor:select-all",
    allowPreview: true,
    name: "Select All",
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
      if (view && isEditorEditable()) deleteLine(view);
    },
  },
  {
    id: "editor:duplicate-line-up",
    name: "Duplicate line up",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) copyLineUp(view);
    },
  },
  {
    id: "editor:duplicate-line-down",
    name: "Duplicate line down",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) copyLineDown(view);
    },
  },
  {
    id: "editor:insert-line-below",
    name: "Insert line below",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) insertBlankLine(view);
    },
  },
  {
    id: "editor:select-parent-syntax",
    name: "Expand selection",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) selectParentSyntax(view);
    },
  },
  {
    id: "editor:select-next-occurrence",
    name: "Select next occurrence",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) selectNextOccurrence(view);
    },
  },
  {
    id: "editor:select-all-occurrences",
    name: "Select all occurrences",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) selectSelectionMatches(view);
    },
  },
  {
    id: "editor:toggle-comment",
    name: "Toggle comment",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) toggleComment(view);
    },
  },
  {
    id: "editor:toggle-blockquote",
    name: "Toggle blockquote",
    category: "Format",
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) toggleBlockquote(view);
    },
  },
  {
    id: "editor:insert-task",
    name: "Insert task with date, priority and repeat",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view && isEditorEditable()) {
        openComposerSession(view, TASK_INSERT_FLOW_ID);
      }
    },
  },
];
/** Find/replace must stay reachable while their own panel has focus. */
const FIND_COMMANDS = new Set(["editor:find", "editor:replace"]);

const commands = editorCommands.map((cmd) => ({
  ...cmd,
  checkCallback: (checking = true) =>
    isEditorCommandAvailable(
      {
        allowPreview: cmd.allowPreview,
        allowFindPanel: FIND_COMMANDS.has(cmd.id),
      },
      checking,
    ),
}));
commands.forEach((cmd) => commandService.register(cmd));
