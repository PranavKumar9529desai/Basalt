/** Link commands and their navigation rows in the context menu. */
import type { SyntaxNode } from "@lezer/common";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { ContextMenuState } from "@workspace/editor";
import { targetFromWikiLinkNode } from "@workspace/editor/wiki-links";
import { wrapSelection } from "@workspace/editor/formatting";
import { IconExternalLink, IconLink } from "@tabler/icons-react";
import type { LeafMode } from "@workspace/utils";
import { resolveActiveController } from "../actions/activeEditor";
import {
  getActiveView,
  registerEditorCommands,
  type EditorCommandDef,
} from "./editorCommandContext";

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

const linkCommands: EditorCommandDef[] = [
  {
    id: "editor:link",
    name: "Add link",
    category: "Editor",
    icon: <IconLink size={16} />,
    callback: () => {
      const view = getActiveView();
      if (view) wrapSelection(view, "[[", "]]");
    },
    contextMenu: {
      group: "link",
      order: 1,
      when: (ctx: ContextMenuState) => ctx.selection.hasSelection && !ctx.isReadOnly,
    },
  },
  {
    id: "editor:external-link",
    name: "Add external link",
    category: "Editor",
    icon: <IconExternalLink size={16} />,
    callback: () => {
      const view = getActiveView();
      if (view) wrapSelection(view, "[", "](url)");
    },
    contextMenu: {
      group: "link",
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
      group: "link",
      order: 3,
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
      group: "link",
      order: 4,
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
      group: "link",
      order: 5,
      when: (ctx: ContextMenuState) => Boolean(ctx.link),
    },
  },
];

export function registerEditorLinkCommands(): void {
  registerEditorCommands(linkCommands);
}
