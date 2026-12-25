import { useEffect, useRef } from "react";
import { openNote } from "../../shared/actions/workspaceActions";
import type { WorkspaceLeaf } from "../../features/workspace";
import type { App } from "../../shared/app";
import {
  mountRecentFilesView,
  type RecentFilesViewHandle,
} from "./RecentFilesView.native";

/**
 * Thin React host bridge around the native imperative Recent files view.
 * Keeps legacy `app-shell/registrations.ts` compatible until shared wiring
 * switches `"recent-files"` to `createRecentFilesBasaltView`.
 */
export function RecentFilesView({
  leaf,
  app,
}: {
  leaf?: WorkspaceLeaf | null;
  app?: App;
} = {}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<RecentFilesViewHandle | null>(null);
  const leafRef = useRef(leaf);
  const appRef = useRef(app);
  leafRef.current = leaf;
  appRef.current = app;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountRecentFilesView(host, {
      leaf: leafRef.current as never,
      app: appRef.current as never,
      onOpenNote: (path) => openNote(path),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, [leaf, app]);

  return <div ref={hostRef} className="h-full min-h-0" />;
}
