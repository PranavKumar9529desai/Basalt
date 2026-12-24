import type { EditorView } from "@codemirror/view";
import { Button } from "@workspace/ui/components/ui/button";
import {
  EMPTY_RAIL_SNAPSHOT,
  railControllerFor,
  railItemsOf,
  type RailItem,
  type RailSnapshot,
} from "@workspace/editor";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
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
  tabId: string;
}

/**
 * Quiet margin outline rail on wide editor viewports. Shows minimal tick bars
 * at rest and reveals a floating jump card on hover or focus-within. Content,
 * active section and activation all come from the rail controller snapshot.
 */
export function MarginOutlineRail({ view }: MarginOutlineRailProps) {
  const { snapshot, activate } = useRail(view);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const items = railItemsOf(snapshot);

  useEffect(() => {
    const card = cardRef.current;
    if (!card || !snapshot.activeItemId) return;
    const active = card.querySelector<HTMLElement>(
      '[data-rail-active="true"]',
    );
    if (!active) return;
    const rowRect = active.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    if (rowRect.height === 0 || cardRect.height === 0) return;
    if (rowRect.top < cardRect.top) {
      card.scrollTop += rowRect.top - cardRect.top;
    } else if (rowRect.bottom > cardRect.bottom) {
      card.scrollTop += rowRect.bottom - cardRect.bottom;
    }
  }, [snapshot.activeItemId]);

  if (items.length < 2) return null;

  return (
    <nav
      aria-label="Note outline"
      className="group/outline pointer-events-auto absolute right-3 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-end xl:flex"
    >
      <div
        aria-hidden="true"
        style={{ height: `min(${items.length * 8 - 6}px, 56vh)`, maxHeight: "56vh" }}
        className="flex flex-col items-end justify-between overflow-hidden px-1.5 py-2 transition-opacity duration-150 group-hover/outline:opacity-0 group-focus-within/outline:opacity-0"
      >
        {items.map((item, index) => (
          <span
            key={`${item.kind}-${item.id}-${index}`}
            className={`${tickWidthClass(item.depth)} h-[2px] shrink-0 rounded-full bg-[var(--sat-text-faint)] opacity-45`}
          />
        ))}
      </div>

      <div
        ref={cardRef}
        className="pointer-events-none absolute right-0 top-1/2 flex max-h-[56vh] w-52 -translate-y-1/2 scale-[0.98] flex-col gap-0.5 overflow-y-auto rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1.5 opacity-0 shadow-[var(--sat-shadow-lg)] transition-all duration-150 group-hover/outline:pointer-events-auto group-hover/outline:scale-100 group-hover/outline:opacity-100 group-focus-within/outline:pointer-events-auto group-focus-within/outline:scale-100 group-focus-within/outline:opacity-100 basalt-slim-scroll"
      >
        {snapshot.groups.map((group) => {
          if (group.items.length === 0) return null;
          return (
            <div key={group.id || "outline"} className="flex flex-col gap-0.5">
              {group.label && (
                <p className="px-2 py-0.5 sat-type-compact uppercase tracking-wider text-[var(--sat-text-faint)]">
                  {group.label}
                </p>
              )}
              {group.items.map((item) => {
                const active = snapshot.activeItemId === item.id;
                const presentation = railRowPresentation(item.role, active);
                return (
                  <Button
                    key={`${group.id}:${item.id}`}
                    type="button"
                    variant="ghost"
                    size="xs"
                    data-rail-active={active ? "true" : undefined}
                    aria-current={active ? "location" : undefined}
                    onClick={() => activate(item)}
                    style={{
                      paddingLeft: `${8 + Math.max(0, Math.min(item.depth, 6) - 1) * 10}px`,
                    }}
                    className={presentation.className}
                  >
                    <span className="truncate">{item.label}</span>
                    {item.badge && (
                      <span className="ml-auto text-[var(--sat-text-faint)]">
                        {item.badge}
                      </span>
                    )}
                  </Button>
                );
              })}
            </div>
          );
        })}
      </div>
    </nav>
  );
}
