import type { EditorView } from "@codemirror/view";
import { buildContextMenuTree } from "@workspace/commands/pure";
import type { ContextMenuState } from "@workspace/editor";
import type { KeybindingService } from "@workspace/keybindings/pure";
import { createClipboard, createSpellcheck } from "@workspace/platform";
import type { ViewServices } from "@workspace/views";
import { getViewEndpoints } from "@workspace/views";
import {
  mountContextMenu,
  type ContextMenuDomNode,
} from "../../components/contextMenuDom";
import "../../components/contextMenuDom.css";
import { useLightboxStore } from "../../store";

export interface LeafContextMenuHost {
  setState(state: ContextMenuState | null): void;
  setView(view: EditorView | null): void;
  destroy(): void;
}

/**
 * Imperative bridge between the editor's context-menu extension state and the
 * DOM context menu renderer (`contextMenuDom.ts`), removing React from the
 * editor context-menu lifecycle.
 */
export function createLeafContextMenuHost(
  services: ViewServices,
  keybindingService: KeybindingService,
): LeafContextMenuHost {
  let view: EditorView | null = null;
  let cleanup: (() => void) | null = null;
  let destroyed = false;

  const close = (): void => {
    if (!cleanup) return;
    const dispose = cleanup;
    cleanup = null;
    dispose();
  };

  const getEndpoints = () => services.endpoints ?? getViewEndpoints();

  const buildNodes = (menuState: ContextMenuState): ContextMenuDomNode[] => {
    const commandService = keybindingService.getCommandService();
    const tree = buildContextMenuTree(
      commandService.getAllCommands(),
      commandService.getContextSubmenus(),
      menuState,
    );
    const list: ContextMenuDomNode[] = [];
    const spelling = menuState.spelling ?? null;
    const embed = menuState.embed ?? null;
    const isImageMenu =
      Boolean(menuState.media) && (embed?.kind ?? "image") === "image";
    const canEditEmbed = Boolean(embed) && !menuState.isReadOnly;
    const showEmbedMenu = isImageMenu || canEditEmbed;

    if (spelling) {
      if (spelling.suggestions.length > 0) {
        list.push(
          ...spelling.suggestions.slice(0, 5).map((suggestion) => ({
            type: "action" as const,
            label: suggestion,
            icon: "replace",
            onSelect: () => {
              if (!view) return;
              if (!view.hasFocus) view.focus();
              view.dispatch({
                changes: {
                  from: spelling.from,
                  to: spelling.to,
                  insert: suggestion,
                },
                selection: { anchor: spelling.from + suggestion.length },
              });
              close();
            },
          })),
        );
      } else {
        list.push({
          type: "action",
          label: "No suggestion",
          disabled: true,
          onSelect: () => {},
        });
      }
      list.push({
        type: "action",
        label: "Add to dictionary",
        icon: "book",
        onSelect: () => {
          void createSpellcheck(getEndpoints()).addWord(spelling.word);
          close();
        },
      });
      if (showEmbedMenu || tree.length > 0) list.push({ type: "separator" });
    }

    if (showEmbedMenu) {
      const media = menuState.media;
      if (isImageMenu && media) {
        list.push(
          {
            type: "action",
            label: "Copy Image",
            icon: "copy",
            onSelect: () => {
              void fetch(media.url)
                .then((res) => res.arrayBuffer())
                .then((buf) => createClipboard(getEndpoints()).writeImage(buf))
                .catch(() => {});
              close();
            },
          },
          {
            type: "action",
            label: "Preview Image",
            icon: "zoom-in",
            onSelect: () => {
              useLightboxStore.getState().openLightbox(
                [{ url: media.url, target: media.target, title: media.target }],
                0,
              );
              close();
            },
          },
        );
      }
      if (canEditEmbed && embed) {
        list.push({
          type: "action",
          label: embed.kind === "image" ? "Remove Image" : "Remove Embed",
          icon: "trash",
          onSelect: () => {
            if (!view) return;
            if (!view.hasFocus) view.focus();
            view.dispatch({
              changes: { from: embed.from, to: embed.to },
              userEvent: "delete.selection",
            });
            close();
          },
        });
        if (embed.resetText) {
          const resetText = embed.resetText;
          list.push({
            type: "action",
            label: "Reset Size",
            icon: "refresh",
            onSelect: () => {
              if (!view) return;
              if (!view.hasFocus) view.focus();
              view.dispatch({
                changes: { from: embed.from, to: embed.to, insert: resetText },
              });
              close();
            },
          });
        }
      }
      if (tree.length > 0) list.push({ type: "separator" });
    }

    list.push(...tree);
    return list;
  };

  return {
    setView(nextView: EditorView | null): void {
      view = nextView;
    },
    setState(menuState: ContextMenuState | null): void {
      close();
      if (destroyed || !menuState) return;
      const commandService = keybindingService.getCommandService();
      cleanup = mountContextMenu({
        x: menuState.x,
        y: menuState.y,
        tree: buildNodes(menuState),
        close,
        run: (commandId, ...args) => {
          if (view && !view.hasFocus) view.focus();
          commandService.execute(commandId, ...args);
          close();
        },
      });
    },
    destroy(): void {
      destroyed = true;
      close();
      view = null;
    },
  };
}
