import type { FC } from "react";
import { useMemo, useRef, useState } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
} from "@workspace/ui/components/ui/context-menu";

interface GraphMenuTarget {
  x: number;
  y: number;
  full: number;
}

interface GraphContextMenuProps {
  menu: GraphMenuTarget | null;
  isTag?: boolean;
  isFolder?: boolean;
  onOpen: (full: number) => void;
  onOpenInNewTab: (full: number) => void;
  onCenter: (full: number) => void;
  onOpenLocalGraph: (full: number) => void;
  onFilter: (full: number) => void;
  onExpand: (full: number) => void;
}

// Right-click node menu. Pure presentational — `Graph` supplies the
// callbacks (which close over refs/services and clear the menu).
export const GraphContextMenu: FC<GraphContextMenuProps> = ({
  menu,
  isTag,
  isFolder,
  onOpen,
  onOpenInNewTab,
  onCenter,
  onOpenLocalGraph,
  onFilter,
  onExpand,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  // Escape/outside dismissal is owned by the primitive; the engine owns
  // clearing `menu` on action callbacks, but it has no close callback here,
  // so a primitive-closed menu stays dismissed until the engine supplies a
  // new menu target (a fresh right-click creates a new object).
  const [dismissedMenu, setDismissedMenu] = useState<GraphMenuTarget | null>(
    null,
  );
  const open = menu !== null && dismissedMenu !== menu;

  // Menu coordinates are canvas-relative; the popup positions in viewport
  // space, so anchor through the host element's live rect (the host sits at
  // the graph wrapper's origin, which is the canvas origin).
  const anchor = useMemo(() => {
    if (!menu) return null;
    return {
      getBoundingClientRect: () => {
        const host = hostRef.current?.getBoundingClientRect();
        return new DOMRect(
          (host?.left ?? 0) + menu.x + 2,
          (host?.top ?? 0) + menu.y + 2,
          0,
          0,
        );
      },
    };
  }, [menu]);

  return (
    <>
      <div
        ref={hostRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 h-0 w-0"
      />
      {open && menu && (
        <ContextMenu
          open
          onOpenChange={(next) => {
            if (!next) setDismissedMenu(menu);
          }}
        >
          <ContextMenuContent anchor={anchor} sideOffset={0} alignOffset={0}>
            {isTag ? (
              <>
                <ContextMenuItem onClick={() => onFilter(menu.full)}>
                  Filter by tag
                </ContextMenuItem>
                <ContextMenuItem onClick={() => onCenter(menu.full)}>
                  Center in Graph
                </ContextMenuItem>
              </>
            ) : (
              <>
                <ContextMenuItem onClick={() => onOpen(menu.full)}>
                  {isFolder ? "Reveal in Files" : "Open"}
                </ContextMenuItem>
                {!isFolder && (
                  <ContextMenuItem onClick={() => onOpenInNewTab(menu.full)}>
                    Open in New Tab
                  </ContextMenuItem>
                )}
                <ContextMenuItem onClick={() => onCenter(menu.full)}>
                  Center in Graph
                </ContextMenuItem>
                <ContextMenuItem onClick={() => onOpenLocalGraph(menu.full)}>
                  Open Local Graph
                </ContextMenuItem>
                <ContextMenuItem onClick={() => onExpand(menu.full)}>
                  Expand neighborhood
                </ContextMenuItem>
              </>
            )}
          </ContextMenuContent>
        </ContextMenu>
      )}
    </>
  );
};
