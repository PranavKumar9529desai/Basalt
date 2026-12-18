import { useCallback, useEffect, useMemo, useState } from "react";
import {
  commandService,
  buildContextMenuTree,
  type MenuItemNode,
} from "@workspace/commands";
import type { ContextMenuState } from "@workspace/editor";
import { createClipboard, createSpellcheck } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import { useLightboxStore } from "../store";
import { mountContextMenu, type ContextMenuDomNode } from "./contextMenuDom";
import type { EditorView } from "@codemirror/view";
import "./contextMenuDom.css";

export interface ContextMenuProps {
  menuState: ContextMenuState | null;
  onMenuStateChange: (state: ContextMenuState | null) => void;
  view?: EditorView | null;
}

/**
 * Mounts the imperative editor context menu. The menu itself is plain DOM
 * (ADR-0136 amendment); React owns only the state bridge: the tree is derived
 * from the editor's menu state and one mount follows it while it is open.
 */
export function ContextMenu({
  menuState,
  onMenuStateChange,
  view,
}: ContextMenuProps) {
  const [commands, setCommands] = useState(commandService.getAllCommands());

  useEffect(() => {
    if (menuState) {
      setCommands(commandService.getAllCommands());
    }
  }, [menuState]);

  const handleCommand = useCallback(
    (commandId: string, ...args: unknown[]) => {
      if (view && !view.hasFocus) {
        view.focus();
      }
      commandService.execute(commandId, ...args);
      onMenuStateChange(null);
    },
    [onMenuStateChange, view],
  );

  const spelling = menuState?.spelling ?? null;
  const embed = menuState?.embed ?? null;
  const isImageMenu =
    Boolean(menuState?.media) && (embed?.kind ?? "image") === "image";
  const canEditEmbed = Boolean(embed) && !menuState?.isReadOnly;
  const showEmbedMenu = isImageMenu || canEditEmbed;

  const applySpellingSuggestion = useCallback(
    (suggestion: string) => {
      if (!view || !spelling) return;
      if (!view.hasFocus) view.focus();
      view.dispatch({
        changes: { from: spelling.from, to: spelling.to, insert: suggestion },
        selection: { anchor: spelling.from + suggestion.length },
      });
      onMenuStateChange(null);
    },
    [onMenuStateChange, spelling, view],
  );

  const addWordToDictionary = useCallback(() => {
    if (!spelling) return;
    void createSpellcheck(getViewEndpoints()).addWord(spelling.word);
    onMenuStateChange(null);
  }, [onMenuStateChange, spelling]);

  const removeEmbed = useCallback(() => {
    if (!view || !embed) return;
    if (!view.hasFocus) view.focus();
    view.dispatch({
      changes: { from: embed.from, to: embed.to },
      userEvent: "delete.selection",
    });
    onMenuStateChange(null);
  }, [embed, onMenuStateChange, view]);

  const resetEmbedSize = useCallback(() => {
    if (!view || !embed?.resetText) return;
    if (!view.hasFocus) view.focus();
    view.dispatch({
      changes: { from: embed.from, to: embed.to, insert: embed.resetText },
    });
    onMenuStateChange(null);
  }, [embed, onMenuStateChange, view]);

  const tree = useMemo<MenuItemNode[]>(
    () =>
      menuState
        ? buildContextMenuTree(
            commands,
            commandService.getContextSubmenus(),
            menuState,
          )
        : [],
    [commands, menuState],
  );

  const nodes = useMemo<ContextMenuDomNode[]>(() => {
    const list: ContextMenuDomNode[] = [];
    if (spelling) {
      if (spelling.suggestions.length > 0) {
        list.push(
          ...spelling.suggestions.slice(0, 5).map((suggestion) => ({
            type: "action" as const,
            label: suggestion,
            icon: "replace",
            onSelect: () => applySpellingSuggestion(suggestion),
          })),
        );
      } else {
        list.push({ type: "action", label: "No suggestion", disabled: true, onSelect: () => {} });
      }
      list.push({
        type: "action",
        label: "Add to dictionary",
        icon: "book",
        onSelect: addWordToDictionary,
      });
      if (showEmbedMenu || tree.length > 0) list.push({ type: "separator" });
    }
    if (showEmbedMenu) {
      const media = menuState?.media;
      if (isImageMenu && media) {
        list.push(
          {
            type: "action",
            label: "Copy Image",
            icon: "copy",
            onSelect: () => {
              void fetch(media.url)
                .then((res) => res.arrayBuffer())
                .then((buf) => createClipboard(getViewEndpoints()).writeImage(buf))
                .catch(() => {});
              onMenuStateChange(null);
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
              onMenuStateChange(null);
            },
          },
        );
      }
      if (canEditEmbed) {
        list.push({
          type: "action",
          label: embed?.kind === "image" ? "Remove Image" : "Remove Embed",
          icon: "trash",
          onSelect: removeEmbed,
        });
        if (embed?.resetText) {
          list.push({
            type: "action",
            label: "Reset Size",
            icon: "refresh",
            onSelect: resetEmbedSize,
          });
        }
      }
      if (tree.length > 0) list.push({ type: "separator" });
    }
    list.push(...tree);
    return list;
  }, [
    addWordToDictionary,
    applySpellingSuggestion,
    canEditEmbed,
    embed,
    isImageMenu,
    menuState?.media,
    onMenuStateChange,
    removeEmbed,
    resetEmbedSize,
    showEmbedMenu,
    spelling,
    tree,
  ]);

  useEffect(() => {
    if (!menuState) return;
    return mountContextMenu({
      x: menuState.x,
      y: menuState.y,
      tree: nodes,
      close: () => onMenuStateChange(null),
      run: handleCommand,
    });
  }, [handleCommand, menuState, nodes, onMenuStateChange]);

  return null;
}
