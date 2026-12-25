import { useCallback, useSyncExternalStore } from "react";
import type { FlatTreeNode } from "../../features/vault";
import type { FileDragService } from "./fileDragService";

/** React hook binding a file-tree row to a host-owned `FileDragService`. */
export function useFileDrag(service: FileDragService) {
  const subscribe = useCallback(
    (listener: () => void) => service.subscribe(listener),
    [service],
  );
  const getSnapshot = useCallback(() => service.isDragging(), [service]);
  const isDraggingFile = useSyncExternalStore(subscribe, getSnapshot);

  const handleFilePointerDown = useCallback(
    (node: FlatTreeNode, event: React.PointerEvent) => {
      service.startPointerSession(
        node,
        event.clientX,
        event.clientY,
        event.button,
      );
    },
    [service],
  );

  return { isDraggingFile, handleFilePointerDown };
}
