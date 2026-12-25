import { useEffect, useRef } from "react";
import {
  mountTagsView,
  type TagsViewHandle,
  type TagsViewProps,
} from "./TagsView.native";

export type { TagsViewProps };

/**
 * Thin React compatibility wrapper until shared registration wiring (#647)
 * mounts `createTagsBasaltView` directly. All view behaviour lives in the
 * native controller.
 */
export function TagsView(props: TagsViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<TagsViewHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const handle = mountTagsView(el, propsRef.current);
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
