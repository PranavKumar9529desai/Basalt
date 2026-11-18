import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from "@workspace/ui/components/ui/context-menu";
import { useTabsStore } from "../store";

export interface TabContextMenuProps {
  tabId: string;
  anchor: HTMLElement;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Right-click actions for one tab. Mirrors Obsidian's tab menu: pin, close,
 * bulk close, copy path, and open the tab in a new pane. */
export function TabContextMenu({
  tabId,
  anchor,
  open,
  onOpenChange,
}: TabContextMenuProps) {
  const tab = useTabsStore((s) => s.tabs[tabId]);
  const togglePinTab = useTabsStore((s) => s.togglePinTab);
  const closeTab = useTabsStore((s) => s.closeTab);
  const closeOtherTabs = useTabsStore((s) => s.closeOtherTabs);
  const closeTabsToRight = useTabsStore((s) => s.closeTabsToRight);
  const activateTab = useTabsStore((s) => s.activateTab);
  const splitActivePane = useTabsStore((s) => s.splitActivePane);

  if (!tab) return null;

  const run = (action: () => void) => () => {
    action();
    onOpenChange(false);
  };

  return (
    <ContextMenu open={open} onOpenChange={onOpenChange}>
      <ContextMenuContent
        anchor={anchor}
        side="bottom"
        align="start"
        className="min-w-44 p-1"
      >
        <ContextMenuItem onClick={run(() => togglePinTab(tabId))}>
          {tab.isPinned ? "Unpin tab" : "Pin tab"}
        </ContextMenuItem>
        <ContextMenuItem onClick={run(() => closeTab(tabId, { force: true }))}>
          Close
        </ContextMenuItem>
        <ContextMenuItem onClick={run(() => closeOtherTabs(tabId))}>
          Close other tabs
        </ContextMenuItem>
        <ContextMenuItem onClick={run(() => closeTabsToRight(tabId))}>
          Close tabs to the right
        </ContextMenuItem>
        <ContextMenuSeparator />
        {!tab.path.startsWith("view://") ? (
          <ContextMenuItem
            onClick={run(() => void navigator.clipboard?.writeText(tab.path))}
          >
            Copy path
          </ContextMenuItem>
        ) : null}
        <ContextMenuItem
          onClick={run(() => {
            activateTab(tabId);
            splitActivePane("horizontal");
          })}
        >
          Split right
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
