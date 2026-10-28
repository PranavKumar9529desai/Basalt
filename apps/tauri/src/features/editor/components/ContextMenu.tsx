import { commandService } from "@workspace/commands";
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
import {
  IconBold,
  IconClearFormatting,
  IconCode,
  IconHighlight,
  IconItalic,
  IconStrikethrough,
} from "@tabler/icons-react";
import { cn } from "@workspace/ui/lib/utils";
import { useCallback, useMemo } from "react";

const HIGHLIGHT_OPTIONS = [
  { id: "editor:highlight", name: "Default", colorClass: "bg-amber-400" },
  { id: "editor:highlight-red", name: "Red", colorClass: "bg-red-500" },
  { id: "editor:highlight-orange", name: "Orange", colorClass: "bg-orange-500" },
  { id: "editor:highlight-yellow", name: "Yellow", colorClass: "bg-yellow-400" },
  { id: "editor:highlight-green", name: "Green", colorClass: "bg-green-500" },
  { id: "editor:highlight-blue", name: "Blue", colorClass: "bg-blue-500" },
  { id: "editor:highlight-purple", name: "Purple", colorClass: "bg-purple-500" },
];
export interface ContextMenuProps {
  /** null = closed. Coordinates come from the CM contextMenu extension. */
  menuState: ContextMenuState | null;
  onMenuStateChange: (state: ContextMenuState | null) => void;
  onSearch?: (query: string) => void;
}

/**
 * Presentational context-menu overlay for the editor. Anchored at the
 * right-click coordinates emitted by the CM contextMenu extension; the
 * menu state lives in the leaf component so it survives document swaps.
 * Command registrations are app-level (shared/editorCommands) and resolve
 * the active editor at execution time — this menu just reads the registry.
 */
export function ContextMenu({
  menuState,
  onMenuStateChange,
  onSearch,
}: ContextMenuProps) {
  const commands = commandService.getCommands();

  const handleCommand = useCallback(
    (commandId: string) => {
      onMenuStateChange(null);
      commandService.execute(commandId);
    },
    [onMenuStateChange],
  );

  const menuAnchor = useMemo(() => {
    if (!menuState) return null;
    return {
      getBoundingClientRect: () => new DOMRect(menuState.x, menuState.y, 0, 0),
    };
  }, [menuState]);

  const editorCommands = commands.filter((c) => c.category === "Editor");
  const tableCommands = commands.filter((c) => c.category === "Table");
  return (
    <MenuRoot
      open={!!menuState}
      onOpenChange={(open) => !open && onMenuStateChange(null)}
    >
      {menuState && (
        <ContextMenuContent anchor={menuAnchor}>
          {editorCommands.map((cmd) => (
            <ContextMenuItem key={cmd.id} onClick={() => handleCommand(cmd.id)}>
              <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                {cmd.icon}
              </div>
              <span>{cmd.name}</span>
            </ContextMenuItem>
          ))}

          <ContextMenuSeparator />

          {menuState.selection.text && (
            <>
              <ContextMenuItem
                onClick={() => {
                  onSearch?.(menuState.selection.text);
                  onMenuStateChange(null);
                }}
              >
                Search for "{menuState.selection.text}"
              </ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}

          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                <IconHighlight size={16} />
              </div>
              <span>Format</span>
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="min-w-44">
              <ContextMenuItem onClick={() => handleCommand("editor:bold")}>
                <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                  <IconBold size={16} />
                </div>
                <span>Bold</span>
              </ContextMenuItem>
              <ContextMenuItem onClick={() => handleCommand("editor:italic")}>
                <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                  <IconItalic size={16} />
                </div>
                <span>Italic</span>
              </ContextMenuItem>
              <ContextMenuItem onClick={() => handleCommand("editor:strikethrough")}>
                <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                  <IconStrikethrough size={16} />
                </div>
                <span>Strikethrough</span>
              </ContextMenuItem>

              <ContextMenuSub>
                <ContextMenuSubTrigger>
                  <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                    <IconHighlight size={16} />
                  </div>
                  <span>Highlight</span>
                </ContextMenuSubTrigger>
                <ContextMenuSubContent className="min-w-36">
                  {HIGHLIGHT_OPTIONS.map((opt) => (
                    <ContextMenuItem key={opt.id} onClick={() => handleCommand(opt.id)}>
                      <span className={cn("mr-2 size-2.5 rounded-full shrink-0", opt.colorClass)} />
                      <span>{opt.name}</span>
                    </ContextMenuItem>
                  ))}
                </ContextMenuSubContent>
              </ContextMenuSub>

              <ContextMenuSeparator />

              <ContextMenuItem onClick={() => handleCommand("editor:code")}>
                <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                  <IconCode size={16} />
                </div>
                <span>Code</span>
              </ContextMenuItem>

              <ContextMenuSeparator />

              <ContextMenuItem onClick={() => handleCommand("editor:clear-formatting")}>
                <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                  <IconClearFormatting size={16} />
                </div>
                <span>Clear formatting</span>
              </ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuSub>
          {menuState.inTable && tableCommands.length > 0 && (
            <ContextMenuSub>
              <ContextMenuSubTrigger>Table</ContextMenuSubTrigger>
              <ContextMenuSubContent>
                {tableCommands.map((cmd) => (
                  <ContextMenuItem
                    key={cmd.id}
                    onClick={() => handleCommand(cmd.id)}
                  >
                    <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                      {cmd.icon}
                    </div>
                    <span>{cmd.name}</span>
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}
        </ContextMenuContent>
      )}
    </MenuRoot>
  );
}
