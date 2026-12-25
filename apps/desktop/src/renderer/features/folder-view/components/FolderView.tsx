import { useEffect, useRef } from "react";
import type { ViewProps } from "@workspace/views";
import { mountFolderView } from "./native/folderView";

/**
 * TEMPORARY React host for the native imperative Folder View. The runtime
 * registration still deep-imports this component; ticket #647 moves the
 * folder leaf registration onto the native BasaltView factory so this thin
 * wrapper (and its remount key) can be deleted.
 */
function FolderViewHost(props: ViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const leafRef = useRef(props.leaf);
  leafRef.current = props.leaf;
  const leafId = props.leafId;
  const tabId = props.tab.id;
  const tabPath = props.tab.path;
  const docEpoch = props.tab.docEpoch;

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;
    const handle = mountFolderView({
      container,
      leafId,
      tab: { id: tabId, path: tabPath, docEpoch },
      leaf: leafRef.current,
    });
    return () => handle.destroy();
  }, [docEpoch, leafId, tabId, tabPath]);

  return <div ref={hostRef} className="h-full w-full" />;
}

/** Remount the folder surface on doc change to reset transient UI state. */
export function FolderView(props: ViewProps) {
  return (
    <FolderViewHost
      key={`${props.tab.path}:${props.tab.docEpoch ?? 0}`}
      {...props}
    />
  );
}
