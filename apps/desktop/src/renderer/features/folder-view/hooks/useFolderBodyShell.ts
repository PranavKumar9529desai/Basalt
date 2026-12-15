import { RunOnceScheduler } from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import {
  resolveEntryMenuAnchor,
  type FolderEntryMenuTarget,
} from "../components/FolderEntryMenuItems";
import type { FolderViewEntry } from "../types";
import { useExternalFileDrop } from "./useExternalFileDrop";

/** Props both folder bodies share; layout-specific wiring stays per body. */
export interface FolderBodyShellProps {
  /** Dense resident entries (bounded by eviction); rows derive by index. */
  entries: FolderViewEntry[];
  /** Legacy sparse snapshot; `getEntryAt` is the primary index derivation. */
  sparseItems?: readonly (FolderViewEntry | undefined)[];
  /** Full virtual count; the body spans it even for unloaded pages. */
  totalCount?: number;
  getEntryAt?: (index: number) => FolderViewEntry | undefined;
  folderPath: string;
  onRefresh: () => Promise<void>;
}

/**
 * Parameterized shell shared by the Cards and List folder bodies: external
 * file drop, sparse-window derivation (`effectiveTotal` / `hasSparseTotal` /
 * `entryAt`), and the entry context-menu state. Layout geometry, the
 * virtualizer, drag, and cursor wiring differ per body and stay there.
 */
export function useFolderBodyShell(props: FolderBodyShellProps) {
  const services = useViewServices();
  const [menuState, setMenuState] = useState<FolderEntryMenuTarget | null>(
    null,
  );

  const externalDrop = useExternalFileDrop({
    folderPath: props.folderPath,
    refresh: props.onRefresh,
    onError: (m) => services.showNotice?.(m),
  });

  // Sparse window not fully resident: the body spans the full virtual count
  // and derives each row by index, and manual reorder is disabled (it would
  // persist a partial order; only folder-drop drags run).
  const effectiveTotal = props.totalCount ?? props.entries.length;
  const hasSparseTotal = effectiveTotal > props.entries.length;
  const getEntryAtProp = props.getEntryAt;
  const sparseItemsProp = props.sparseItems;
  const entryAt = useCallback(
    (index: number): FolderViewEntry | undefined =>
      getEntryAtProp?.(index) ?? sparseItemsProp?.[index],
    [getEntryAtProp, sparseItemsProp],
  );

  const openMenu = useCallback(
    (entry: FolderViewEntry, anchor: HTMLElement) => {
      setMenuState({ entry, anchor });
    },
    [],
  );

  // Deferred menu open on the shared scheduler (0 ms): the context-menu
  // event completes first, then the menu anchors on the settled target.
  const pendingMenuRef = useRef<FolderEntryMenuTarget | null>(null);
  const menuSchedulerRef = useRef<RunOnceScheduler | null>(null);
  if (!menuSchedulerRef.current) {
    menuSchedulerRef.current = new RunOnceScheduler(() => {
      const pending = pendingMenuRef.current;
      if (pending) setMenuState(pending);
    }, 0);
  }
  useEffect(() => () => menuSchedulerRef.current?.dispose(), []);

  const handleEntryContextMenu = useCallback(
    (entry: FolderViewEntry, event: ReactMouseEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      const anchor = resolveEntryMenuAnchor(event.currentTarget);
      pendingMenuRef.current = { entry, anchor };
      menuSchedulerRef.current?.schedule();
    },
    [],
  );

  return {
    services,
    externalDrop,
    effectiveTotal,
    hasSparseTotal,
    entryAt,
    menuState,
    setMenuState,
    openMenu,
    handleEntryContextMenu,
  };
}
