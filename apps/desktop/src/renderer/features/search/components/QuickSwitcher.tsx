import { useLayoutEffect, useRef } from "react";
import { QuickSwitcherController } from "../lib/switcherController";
import type { QuickSwitcherOpenOptions } from "../types";

export interface QuickSwitcherProps {
  /** Called when the user confirms a vault-relative path. */
  onOpen: (path: string, options?: QuickSwitcherOpenOptions) => void;
  /** Called when the user confirms the "Create new note: <query>" row or a
   *  create keyboard shortcut. `options.mode` carries the modifier target. */
  onCreate?: (
    name: string,
    options?: QuickSwitcherOpenOptions,
  ) => boolean | Promise<boolean>;
  /** Optional recent paths (MRU) to prioritise on empty query. */
  recentPaths?: string[];
  /** Optional lazy getter for recent paths, invoked once on switcher open. */
  getRecentPaths?: () => string[];
}

/** Thin host for the imperative quick switcher prompt surface. */
export function QuickSwitcher(props: QuickSwitcherProps) {
  const controllerRef = useRef<QuickSwitcherController | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  useLayoutEffect(() => {
    const controller = new QuickSwitcherController({
      onOpen: (path, options) => propsRef.current.onOpen(path, options),
      onCreate: propsRef.current.onCreate
        ? (name, options) => {
            const handler = propsRef.current.onCreate;
            if (!handler) return false;
            return options === undefined
              ? handler(name)
              : handler(name, options);
          }
        : undefined,
      recentPaths: propsRef.current.recentPaths,
      getRecentPaths: propsRef.current.getRecentPaths,
    });
    controllerRef.current = controller;
    return () => {
      controller.destroy();
      controllerRef.current = null;
    };
  }, []);
  return null;
}
