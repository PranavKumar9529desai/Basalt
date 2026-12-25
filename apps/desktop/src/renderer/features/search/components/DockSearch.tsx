import { useEffect, useRef } from "react";
import type { SearchAppLike } from "../types";
import {
  mountDockSearch,
  type DockSearchHandle,
} from "./DockSearch.native";

interface DockSearchProps {
  onOpenNote: (path: string, line?: number) => void;
  onBookmarkSearch?: (query: string) => void;
  /** App hub slice; when supplied, typed batches re-run the dock query. */
  app?: SearchAppLike | null;
}

export function DockSearch({
  onOpenNote,
  onBookmarkSearch,
  app,
}: DockSearchProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<DockSearchHandle | null>(null);
  const callbacksRef = useRef({ onOpenNote, onBookmarkSearch });
  callbacksRef.current = { onOpenNote, onBookmarkSearch };
  const hasBookmark = Boolean(onBookmarkSearch);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountDockSearch(host, {
      onOpenNote: (path, line) => callbacksRef.current.onOpenNote(path, line),
      ...(hasBookmark
        ? {
            onBookmarkSearch: (query: string) =>
              callbacksRef.current.onBookmarkSearch?.(query),
          }
        : {}),
      app,
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, [app, hasBookmark]);

  return <div ref={hostRef} className="h-full min-h-0" />;
}
