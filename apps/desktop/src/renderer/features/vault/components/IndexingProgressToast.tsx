import { useLayoutEffect, useRef } from "react";
import {
  mountIndexingProgressToast,
  type IndexingProgressToastHandle,
} from "./IndexingProgressToast.native";
import type { IndexingSnapshotSource } from "../hooks/useIndexingSnapshot";

/**
 * Connected toast over the hub indexing snapshot: thin React adapter over
 * `mountIndexingProgressToast` (wrapper cleanup deferred to #647).
 */
export function IndexingProgressToast({
  vault,
}: { vault?: IndexingSnapshotSource | null } = {}) {
  const handleRef = useRef<IndexingProgressToastHandle | null>(null);
  const vaultRef = useRef(vault);
  vaultRef.current = vault;

  useLayoutEffect(() => {
    const handle = mountIndexingProgressToast({ vault: vaultRef.current });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({ vault });
  }, [vault]);

  return null;
}
