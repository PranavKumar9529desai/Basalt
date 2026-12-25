import { useEffect, useRef } from "react";
import {
  mountOutgoingLinksView,
  type OutgoingLinksViewHandle,
  type OutgoingLinksViewProps,
} from "./OutgoingLinksView.native";

export type { OutgoingLinksViewProps };

/**
 * Thin React compatibility wrapper until shared registration wiring (#647)
 * mounts `createOutgoingLinksBasaltView` directly. All view behaviour lives
 * in the native controller.
 */
export function OutgoingLinksView(props: OutgoingLinksViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<OutgoingLinksViewHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const handle = mountOutgoingLinksView(el, propsRef.current);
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
