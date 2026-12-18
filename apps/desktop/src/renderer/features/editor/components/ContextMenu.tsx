import { Icon } from "@workspace/ui/components/icons";
import type React from "react";
import {
  commandService,
  buildContextMenuTree,
  type MenuItemNode,
} from "@workspace/commands";
import { HIGHLIGHT_COLORS, type ContextMenuState } from "@workspace/editor";
import {
  ContextMenu as MenuRoot,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@workspace/ui/components/ui/context-menu";
import { createClipboard, createSpellcheck } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";
import { useLightboxStore } from "../store";
import { MenuGridPicker } from "./MenuGridPicker";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { EditorView } from "@codemirror/view";
import {
  mountContextMenuVanillaPrototype,
  type ContextMenuVanillaNode,
} from "./ContextMenuVanillaPrototype";

export interface ContextMenuProps {
  menuState: ContextMenuState | null;
  onMenuStateChange: (state: ContextMenuState | null) => void;
  view?: EditorView | null;
  leafId?: string;
}

const ICON_SLOT =
  "flex size-4 shrink-0 items-center justify-center text-[var(--sat-text-muted)]";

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

  const menuAnchor = useMemo(() => {
    if (!menuState) return null;
    return {
      getBoundingClientRect: () => new DOMRect(menuState.x, menuState.y, 0, 0),
    };
  }, [menuState]);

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

  const renderMenuNode = (
    node: MenuItemNode,
    position: number,
  ): React.ReactNode => {
    if (node.type === "separator") {
      return <ContextMenuSeparator key={`separator-${position}`} />;
    }

    if (node.type === "submenu") {
      return (
        <ContextMenuSub key={`submenu-${node.id}`}>
          <ContextMenuSubTrigger className="gap-2">
            {node.icon && <span className={ICON_SLOT}>{node.icon}</span>}
            <span className="min-w-0 truncate">{node.title}</span>
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {node.children.map(renderMenuNode)}
          </ContextMenuSubContent>
        </ContextMenuSub>
      );
    }

    const { command } = node;
    const highlightColor = command.id.startsWith("editor:highlight-")
      ? HIGHLIGHT_COLORS.find(
          (color) => `editor:highlight-${color.id}` === command.id,
        )
      : undefined;
    const icon = highlightColor ? (
      <span className={ICON_SLOT}>
        <span
          className="size-3.5 rounded-full"
          style={{
            backgroundColor: highlightColor.swatch || "transparent",
            boxShadow: highlightColor.swatch
              ? "none"
              : "inset 0 0 0 1px var(--sat-layout-border)",
          }}
        />
      </span>
    ) : command.icon ? (
      <span className={ICON_SLOT}>{command.icon}</span>
    ) : null;
    const onClick = () => handleCommand(command.id);

    const picker = command.contextMenu?.picker;
    if (picker) {
      return (
        <ContextMenuSub key={command.id}>
          <ContextMenuSubTrigger className="gap-2" disabled={node.disabled}>
            {icon}
            <span className="min-w-0 truncate">{node.label}</span>
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <MenuGridPicker
              options={picker.options}
              columns={picker.columns}
              value={picker.value}
              onPick={(optionId) => handleCommand(command.id, optionId)}
            />
          </ContextMenuSubContent>
        </ContextMenuSub>
      );
    }

    if (node.checked !== undefined) {
      return (
        <ContextMenuCheckboxItem
          key={command.id}
          checked={node.checked}
          disabled={node.disabled}
          onClick={onClick}
          className="gap-2"
        >
          {icon}
          <span className="min-w-0 truncate">{node.label}</span>
        </ContextMenuCheckboxItem>
      );
    }

    return (
      <ContextMenuItem
        key={command.id}
        disabled={node.disabled}
        onClick={onClick}
        className="gap-2"
      >
        {icon}
        <span className="min-w-0 truncate">{node.label}</span>
      </ContextMenuItem>
    );
  };

  const tree = useMemo(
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

  const vanillaTree = useMemo<ContextMenuVanillaNode[]>(() => {
    const nodes: ContextMenuVanillaNode[] = [];
    if (spelling) {
      if (spelling.suggestions.length > 0) {
        nodes.push(
          ...spelling.suggestions.slice(0, 5).map((suggestion) => ({
            type: "action" as const,
            label: suggestion,
            icon: "replace",
            onSelect: () => applySpellingSuggestion(suggestion),
          })),
        );
      } else {
        nodes.push({ type: "action", label: "No suggestion", disabled: true, onSelect: () => {} });
      }
      nodes.push({
        type: "action",
        label: "Add to dictionary",
        icon: "book",
        onSelect: addWordToDictionary,
      });
      if (showEmbedMenu || tree.length > 0) nodes.push({ type: "separator" });
    }
    if (showEmbedMenu) {
      const media = menuState?.media;
      if (isImageMenu && media) {
        nodes.push(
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
        nodes.push({
          type: "action",
          label: embed?.kind === "image" ? "Remove Image" : "Remove Embed",
          icon: "trash",
          onSelect: removeEmbed,
        });
        if (embed?.resetText) {
          nodes.push({
            type: "action",
            label: "Reset Size",
            icon: "refresh",
            onSelect: resetEmbedSize,
          });
        }
      }
      if (tree.length > 0) nodes.push({ type: "separator" });
    }
    nodes.push(...tree);
    return nodes;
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

  const vanillaPrototype =
    import.meta.env.DEV &&
    import.meta.env.VITE_CONTEXT_MENU_RENDERER === "vanilla";

  useEffect(() => {
    if (!vanillaPrototype || !menuState) return;
    return mountContextMenuVanillaPrototype({
      x: menuState.x,
      y: menuState.y,
      tree: vanillaTree,
      close: () => onMenuStateChange(null),
      run: (commandId, ...args) => handleCommand(commandId, ...args),
    });
  }, [handleCommand, menuState, onMenuStateChange, vanillaPrototype, vanillaTree]);

  if (vanillaPrototype) return null;

  return (
    <MenuRoot
      open={!!menuState}
      onOpenChange={(open) => !open && onMenuStateChange(null)}
    >
      {menuState && (
        <ContextMenuContent anchor={menuAnchor}>
          {spelling && (
            <>
              {spelling.suggestions.length > 0 ? (
                spelling.suggestions.slice(0, 5).map((suggestion) => (
                  <ContextMenuItem
                    key={suggestion}
                    onClick={() => applySpellingSuggestion(suggestion)}
                    className="gap-2"
                  >
                    <span className={ICON_SLOT}>
                      <Icon name="replace" size={16} />
                    </span>
                    <span className="min-w-0 truncate">{suggestion}</span>
                  </ContextMenuItem>
                ))
              ) : (
                <ContextMenuItem disabled className="gap-2">
                  <span className={ICON_SLOT} aria-hidden="true" />
                  <span>No suggestion</span>
                </ContextMenuItem>
              )}
              <ContextMenuItem onClick={addWordToDictionary} className="gap-2">
                <span className={ICON_SLOT}>
                  <Icon name="book" size={16} />
                </span>
                <span>Add to dictionary</span>
              </ContextMenuItem>
              {(showEmbedMenu || tree.length > 0) && <ContextMenuSeparator />}
            </>
          )}
          {showEmbedMenu && (
            <>
              {isImageMenu && menuState.media && (
                <>
                  <ContextMenuItem
                    onClick={() => {
                      const url = menuState.media!.url;
                      void fetch(url)
                        .then((res) => res.arrayBuffer())
                        .then((buf) =>
                          createClipboard(getViewEndpoints()).writeImage(buf),
                        )
                        .catch(() => {});
                      onMenuStateChange(null);
                    }}
                  >
                    <span className={ICON_SLOT}>
                      <Icon name="copy" size={16} />
                    </span>
                    <span>Copy Image</span>
                  </ContextMenuItem>
                  <ContextMenuItem
                    onClick={() => {
                      const media = menuState.media!;
                      useLightboxStore.getState().openLightbox(
                        [
                          {
                            url: media.url,
                            target: media.target,
                            title: media.target,
                          },
                        ],
                        0,
                      );
                      onMenuStateChange(null);
                    }}
                  >
                    <span className={ICON_SLOT}>
                      <Icon name="zoom-in" size={16} />
                    </span>
                    <span>Preview Image</span>
                  </ContextMenuItem>
                </>
              )}
              {canEditEmbed && (
                <>
                  <ContextMenuItem onClick={removeEmbed}>
                    <span className={ICON_SLOT}>
                      <Icon name="trash" size={16} />
                    </span>
                    <span>
                      {embed?.kind === "image"
                        ? "Remove Image"
                        : "Remove Embed"}
                    </span>
                  </ContextMenuItem>
                  {embed?.resetText && (
                    <ContextMenuItem onClick={resetEmbedSize}>
                      <span className={ICON_SLOT}>
                        <Icon name="refresh" size={16} />
                      </span>
                      <span>Reset Size</span>
                    </ContextMenuItem>
                  )}
                </>
              )}
              {tree.length > 0 && <ContextMenuSeparator />}
            </>
          )}
          {tree.map(renderMenuNode)}
        </ContextMenuContent>
      )}
    </MenuRoot>
  );
}
