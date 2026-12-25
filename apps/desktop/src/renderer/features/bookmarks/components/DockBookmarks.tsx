import { useEffect, useRef } from "react";
import {
  mountDockBookmarks,
  type DockBookmarksHandle,
  type DockBookmarksProps,
} from "./DockBookmarks.native";

export type { DockBookmarksProps };

/**
 * Thin React compatibility wrapper until shared registration wiring (#647)
 * mounts `createBookmarksBasaltView` directly. All view behaviour lives in
 * the native controller.
 */
export function DockBookmarks(props: DockBookmarksProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<DockBookmarksHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const handle = mountDockBookmarks(el, propsRef.current);
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useEffect(() => {
    handleRef.current?.update(props);
  });

  return <div ref={hostRef} className="h-full min-h-0 flex-1" />;
}
