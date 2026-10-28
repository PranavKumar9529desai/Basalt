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
  IconH1,
  IconH2,
  IconH3,
  IconHighlight,
  IconItalic,
  IconStrikethrough,
} from "@tabler/icons-react";
import { useCallback, useMemo } from "react";

const HIGHLIGHT_OPTIONS = [
  { id: "editor:highlight", name: "Default", colorVar: "var(--sat-highlight-bg, #facc15)" },
  { id: "editor:highlight-red", name: "Red", colorVar: "var(--sat-state-error, #ef4444)" },
  { id: "editor:highlight-orange", name: "Orange", colorVar: "var(--sat-state-warning, #f97316)" },
  { id: "editor:highlight-yellow", name: "Yellow", colorVar: "var(--sat-highlight-yellow, #eab308)" },
  { id: "editor:highlight-green", name: "Green", colorVar: "var(--sat-state-success, #22c55e)" },
  { id: "editor:highlight-blue", name: "Blue", colorVar: "var(--sat-state-info, #3b82f6)" },
  { id: "editor:highlight-purple", name: "Purple", colorVar: "var(--sat-accent-primary, #a855f7)" },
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
                      <span
                        className="mr-2 size-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: opt.colorVar }}
                      />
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
              <ContextMenuItem onClick={() => handleCommand("editor:heading-1")}>
                <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                  <IconH1 size={16} />
                </div>
                <span>Heading 1</span>
              </ContextMenuItem>
              <ContextMenuItem onClick={() => handleCommand("editor:heading-2")}>
                <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                  <IconH2 size={16} />
                </div>
                <span>Heading 2</span>
              </ContextMenuItem>
              <ContextMenuItem onClick={() => handleCommand("editor:heading-3")}>
                <div className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                  <IconH3 size={16} />
                </div>
                <span>Heading 3</span>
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
