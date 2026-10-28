import {
  commandService,
  type Command,
  type CommandContextMenuGroup,
} from "@workspace/commands";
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
import { useCallback, useMemo } from "react";
import type { EditorView } from "@codemirror/view";

export interface ContextMenuProps {
  /** null = closed. Coordinates come from the CM contextMenu extension. */
  menuState: ContextMenuState | null;
  onMenuStateChange: (state: ContextMenuState | null) => void;
  onSearch?: (query: string) => void;
  view?: EditorView | null;
}

/**
 * Presentational context-menu overlay for the editor. Anchored at the
 * right-click coordinates emitted by the CM contextMenu extension; the
 * menu state lives in the leaf component so it survives document swaps.
 * Assembles contextual command groups based on the right-click snapshot.
 */
export function ContextMenu({
  menuState,
  onMenuStateChange,
  onSearch,
  view,
}: ContextMenuProps) {
  const commands = commandService.getCommands();

  const handleCommand = useCallback(
    (commandId: string) => {
      onMenuStateChange(null);
      if (view && !view.hasFocus) {
        view.focus();
      }
      commandService.execute(commandId);
    },
    [onMenuStateChange, view],
  );

  const menuAnchor = useMemo(() => {
    if (!menuState) return null;
    return {
      getBoundingClientRect: () => new DOMRect(menuState.x, menuState.y, 0, 0),
    };
  }, [menuState]);

  const getGroup = useCallback(
    (group: CommandContextMenuGroup) => {
      if (!menuState) return [];
      return commands
        .filter(
          (cmd) =>
            cmd.contextMenu?.group === group &&
            (!cmd.contextMenu.when || cmd.contextMenu.when(menuState)),
        )
        .sort((a, b) => (a.contextMenu?.order ?? 0) - (b.contextMenu?.order ?? 0));
    },
    [commands, menuState],
  );

  const navCommands = useMemo(() => getGroup("navigation"), [getGroup]);
  const selectionCommands = useMemo(() => getGroup("selection"), [getGroup]);
  const clipboardCommands = useMemo(() => getGroup("clipboard"), [getGroup]);
  const extensionCommands = useMemo(() => getGroup("extensions"), [getGroup]);

  const formatCommands = useMemo(
    () => commands.filter((c) => c.category === "Format"),
    [commands],
  );

  const tableCommands = useMemo(
    () => commands.filter((c) => c.category === "Table"),
    [commands],
  );

  const searchQuery = useMemo(() => {
    if (!menuState) return "";
    const raw = menuState.selection.hasSelection
      ? menuState.selection.text
      : (menuState.wordAtCursor ?? "");
    return raw.trim();
  }, [menuState]);

  const renderCommandItem = (cmd: Command) => (
    <ContextMenuItem key={cmd.id} onClick={() => handleCommand(cmd.id)}>
      <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
        {cmd.icon}
      </div>
      <span>{cmd.name}</span>
    </ContextMenuItem>
  );
  return (
    <MenuRoot
      open={!!menuState}
      onOpenChange={(open) => !open && onMenuStateChange(null)}
    >
      {menuState && (
        <ContextMenuContent anchor={menuAnchor}>
          {/* Navigation group: e.g. Follow link under cursor */}
          {navCommands.map(renderCommandItem)}
          {navCommands.length > 0 && <ContextMenuSeparator />}

          {/* Selection group: e.g. WikiLink, External link */}
          {selectionCommands.map(renderCommandItem)}
          {selectionCommands.length > 0 && <ContextMenuSeparator />}

          {/* Search for selection / word */}
          {searchQuery && (
            <>
              <ContextMenuItem
                onClick={() => {
                  onSearch?.(searchQuery);
                  onMenuStateChange(null);
                }}
              >
                Search for "{searchQuery}"
              </ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}

          {/* Format Submenu (omitted in code blocks or read-only) */}
          {!menuState.inCodeBlock && !menuState.isReadOnly && formatCommands.length > 0 && (
            <ContextMenuSub>
              <ContextMenuSubTrigger>Format</ContextMenuSubTrigger>
              <ContextMenuSubContent>
                {formatCommands.map(renderCommandItem)}
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}

          {/* Table Submenu (only when in markdown table and not read-only) */}
          {menuState.inTable && !menuState.isReadOnly && tableCommands.length > 0 && (
            <ContextMenuSub>
              <ContextMenuSubTrigger>Table</ContextMenuSubTrigger>
              <ContextMenuSubContent>
                {tableCommands.map(renderCommandItem)}
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}

          {/* Contributed extensions */}
          {extensionCommands.map(renderCommandItem)}

          {/* Clipboard group (Cut, Copy, Paste, Paste as formatted, Select All) */}
          {clipboardCommands.length > 0 && (
            <>
              <ContextMenuSeparator />
              {clipboardCommands.map(renderCommandItem)}
            </>
          )}
        </ContextMenuContent>
      )}
    </MenuRoot>
  );
}
