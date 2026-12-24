import type { EditorView } from "@codemirror/view";
import { Button } from "@workspace/ui/components/ui/button";
import {
  EMPTY_RAIL_SNAPSHOT,
  railControllerFor,
  type RailItem,
  type RailSnapshot,
} from "@workspace/editor";
import { useCallback, useSyncExternalStore } from "react";
import { railRowPresentation } from "./railPresentation";

function tickWidthClass(depth: number): string {
  if (depth <= 1) return "w-4";
  if (depth === 2) return "w-3";
  return "w-2";
}

function useRail(view: EditorView | null): {
  snapshot: RailSnapshot;
  activate: (item: RailItem) => void;
} {
  const controller = view ? railControllerFor(view) : undefined;
  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      controller?.subscribe(onStoreChange) ?? (() => {}),
    [controller],
  );
  const getSnapshot = useCallback(
    () => controller?.getSnapshot() ?? EMPTY_RAIL_SNAPSHOT,
    [controller],
  );
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const activate = useCallback(
    (item: RailItem) => controller?.activate(item),
    [controller],
  );
  return { snapshot, activate };
}

export interface MarginOutlineRailProps {
  view: EditorView | null;
}

/**
 * Quiet margin outline rail on wide editor viewports. Shows minimal tick bars
 * at rest and reveals a floating jump card on hover or focus-within. Content,
 * active section and activation all come from the rail controller snapshot.
 */
export function MarginOutlineRail({ view }: MarginOutlineRailProps) {
  const { snapshot, activate } = useRail(view);
  const items = snapshot.items;

  if (items.length < 2) return null;

  return (
    <nav
      aria-label="Note outline"
      className="group/outline pointer-events-auto absolute right-3 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-end xl:flex"
    >
      <div
        aria-hidden="true"
        style={{
          height: `min(${items.length * 8 + 10}px, 56vh)`,
          maxHeight: "56vh",
        }}
        className="flex flex-col items-end justify-between overflow-hidden px-1.5 py-2 transition-opacity duration-150 group-hover/outline:opacity-0 group-focus-within/outline:opacity-0"
      >
        {items.map((item, index) => (
          <span
            key={`${item.id}-${index}`}
            className={`${tickWidthClass(item.depth)} h-[2px] shrink-0 rounded-full bg-[var(--sat-text-faint)] opacity-45`}
          />
        ))}
      </div>

      <div className="pointer-events-none absolute right-0 top-1/2 flex max-h-[56vh] w-52 -translate-y-1/2 scale-[0.98] flex-col gap-0.5 overflow-y-auto rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1.5 opacity-0 shadow-[var(--sat-shadow-lg)] transition-all duration-150 group-hover/outline:pointer-events-auto group-hover/outline:scale-100 group-hover/outline:opacity-100 group-focus-within/outline:pointer-events-auto group-focus-within/outline:scale-100 group-focus-within/outline:opacity-100 basalt-slim-scroll">
        {items.map((item) => {
          const active = snapshot.activeItemId === item.id;
          return (
            <Button
              key={item.id}
              type="button"
              variant="ghost"
              size="xs"
              data-rail-active={active ? "true" : undefined}
              onClick={() => activate(item)}
              style={{
                paddingLeft: `${8 + Math.max(0, Math.min(item.depth, 6) - 1) * 10}px`,
              }}
              className={railRowPresentation(active).className}
            >
              <span className="truncate">{item.label}</span>
            </Button>
          );
        })}
      </div>
    </nav>
  );
}
