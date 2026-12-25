import { useEffect, useRef } from "react";
import {
  mountBacklinksView,
  type BacklinksViewHandle,
  type BacklinksViewProps,
} from "./BacklinksView.native";

export type { BacklinksViewProps };

/**
 * Thin React compatibility wrapper until shared registration wiring (#647)
 * mounts `createBacklinksBasaltView` directly. All view behaviour lives in
 * the native controller.
 */
export function BacklinksView(props: BacklinksViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<BacklinksViewHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const handle = mountBacklinksView(el, propsRef.current);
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
