/**
 * Temporary thin React wrapper over the native kanban preview
 * (`native/kanbanPreview.ts`). Keeps the unowned app-shell registration path
 * working until Stage 4 wiring switches previews to native builders.
 */
import { memo, useEffect, useRef } from "react";
import {
  mountKanbanPreview,
  type KanbanPreviewHandle,
  type KanbanPreviewProps,
} from "./native/kanbanPreview";

export type { KanbanPreviewProps };

export const KanbanPreview = memo(function KanbanPreview(
  props: KanbanPreviewProps,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<KanbanPreviewHandle | null>(null);
  const initialRef = useRef(props);
  const { path, variant, align, query, matchText, rawContent } = props;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountKanbanPreview(host, initialRef.current);
    handleRef.current = handle;
    return () => {
      handleRef.current = null;
      handle.destroy();
    };
  }, []);

  useEffect(() => {
    handleRef.current?.update({
      path,
      variant,
      align,
      query,
      matchText,
      rawContent,
    });
  }, [path, variant, align, query, matchText, rawContent]);

  return <div ref={hostRef} className="h-full w-full" />;
});
