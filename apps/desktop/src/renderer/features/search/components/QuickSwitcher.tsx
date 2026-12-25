import { useLayoutEffect, useRef } from "react";

import {
  mountQuickSwitcher,
  type MountQuickSwitcherOptions,
  type QuickSwitcherHandle,
} from "./QuickSwitcher.native";

export type QuickSwitcherProps = MountQuickSwitcherOptions;

/** Compatibility host for the unowned Overlays lazy import (native host lives in QuickSwitcher.native.ts). */
export function QuickSwitcher(props: QuickSwitcherProps) {
  const propsRef = useRef(props);
  propsRef.current = props;
  const handleRef = useRef<QuickSwitcherHandle | null>(null);

  useLayoutEffect(() => {
    const handle = mountQuickSwitcher({
      search: propsRef.current.search,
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
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, [props.search]);

  return null;
}
