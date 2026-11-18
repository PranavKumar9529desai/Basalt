import type React from "react";
import {
  commandService,
  buildContextMenuTree,
  type MenuItemNode,
} from "@workspace/commands";
import { ensureEditorCommandsLoaded } from "../../../app-shell";
import { type ContextMenuState } from "@workspace/editor";
import {
  ContextMenu as MenuRoot,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@workspace/ui/components/ui/context-menu";
import { IconCopy, IconRefresh, IconTrash, IconZoomIn } from "@tabler/icons-react";
import { clipboard } from "@workspace/platform";
import { useLightboxStore } from "../store";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { EditorView } from "@codemirror/view";

export interface ContextMenuProps {
  menuState: ContextMenuState | null;
  onMenuStateChange: (state: ContextMenuState | null) => void;
  onSearch?: (query: string) => void;
  view?: EditorView | null;
  paneId?: string;
}

export function ContextMenu({
  menuState,
  onMenuStateChange,
  onSearch,
  view,
}: ContextMenuProps) {
  const [commands, setCommands] = useState(commandService.getAllCommands());

  useEffect(() => {
    void ensureEditorCommandsLoaded().then(() => {
      setCommands(commandService.getAllCommands());
    });
  }, []);

  useEffect(() => {
    if (menuState) {
      setCommands(commandService.getAllCommands());
    }
  }, [menuState]);

  const handleCommand = useCallback(
    (commandId: string) => {
      if (view && !view.hasFocus) {
        view.focus();
      }
      commandService.execute(commandId);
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

  const searchQuery = useMemo(() => {
    if (!menuState) return "";
    const raw = menuState.selection.hasSelection
      ? menuState.selection.text
      : (menuState.wordAtCursor ?? "");
    return raw.trim();
  }, [menuState]);

  const embed = menuState?.embed ?? null;
  const isImageMenu =
    Boolean(menuState?.media) && (embed?.kind ?? "image") === "image";
  const canEditEmbed = Boolean(embed) && !menuState?.isReadOnly;
  const showEmbedMenu = isImageMenu || canEditEmbed;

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

  const renderMenuNode = (node: MenuItemNode): React.ReactNode => {
    if (node.type === "command") {
      return (
        <ContextMenuItem key={node.command.id} onClick={() => handleCommand(node.command.id)}>
          <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
            {node.command.icon}
          </div>
          <span>{node.command.contextMenu?.label ?? node.command.name}</span>
        </ContextMenuItem>
      );
    }

    if (node.type === "submenu") {
      return (
        <ContextMenuSub key={node.id}>
          <ContextMenuSubTrigger>
            {node.icon && <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">{node.icon}</div>}
            <span>{node.title}</span>
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="min-w-28">
            {node.children.map(renderMenuNode)}
          </ContextMenuSubContent>
        </ContextMenuSub>
      );
    }

    return <ContextMenuSeparator key={`sep-${node.type}`} />;
  };

  const tree = useMemo(() => {
    if (!menuState) return [];
    return buildContextMenuTree(commands, menuState);
  }, [commands, menuState]);

  return (
    <MenuRoot
      open={!!menuState}
      onOpenChange={(open) => !open && onMenuStateChange(null)}
    >
      {menuState && (
        <ContextMenuContent anchor={menuAnchor}>
          {showEmbedMenu && (
            <>
              {isImageMenu && menuState.media && (
                <>
                  <ContextMenuItem
                    onClick={() => {
                      const url = menuState.media!.url;
                      void fetch(url)
                        .then((res) => res.arrayBuffer())
                        .then((buf) => clipboard.writeImage(buf))
                        .catch(() => {});
                      onMenuStateChange(null);
                    }}
                  >
                    <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                      <IconCopy size={14} />
                    </div>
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
                    <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                      <IconZoomIn size={14} />
                    </div>
                    <span>Preview Image</span>
                  </ContextMenuItem>
                </>
              )}
              {canEditEmbed && (
                <>
                  <ContextMenuItem onClick={removeEmbed}>
                    <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                      <IconTrash size={14} />
                    </div>
                    <span>
                      {embed?.kind === "image" ? "Remove Image" : "Remove Embed"}
                    </span>
                  </ContextMenuItem>
                  {embed?.resetText && (
                    <ContextMenuItem onClick={resetEmbedSize}>
                      <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                        <IconRefresh size={14} />
                      </div>
                      <span>Reset Size</span>
                    </ContextMenuItem>
                  )}
                </>
              )}
              {tree.length > 0 && <ContextMenuSeparator />}
            </>
          )}
          {tree.map(renderMenuNode)}

          {searchQuery && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                onClick={() => {
                  onSearch?.(searchQuery);
                  onMenuStateChange(null);
                }}
              >
                Search for "{searchQuery}"
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      )}
    </MenuRoot>
  );
}
