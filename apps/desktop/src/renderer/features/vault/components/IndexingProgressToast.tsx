import { useEffect, useState } from "react";
import { IndexingToast } from "@workspace/ui/components/indexing-toast";
import {
  useIndexingSnapshot,
  type IndexingSnapshotSource,
} from "../hooks/useIndexingSnapshot";

const COMPLETE_LINGER_MS = 1500;

/**
 * Connected toast over the hub indexing snapshot: progress paints live,
 * completion lingers briefly (keyed on `settleEpoch`), dismiss hides the
 * current run.
 */
export function IndexingProgressToast({
  vault,
}: { vault?: IndexingSnapshotSource | null } = {}) {
  const snapshot = useIndexingSnapshot(vault);
  const [hidden, setHidden] = useState(false);
  const [completeVisible, setCompleteVisible] = useState(false);

  const progressMissing = snapshot.progress === null;
  useEffect(() => {
    setHidden(false);
    if (snapshot.settleEpoch <= 0 || progressMissing) {
      setCompleteVisible(false);
      return;
    }
    setCompleteVisible(true);
    const timer = setTimeout(() => setCompleteVisible(false), COMPLETE_LINGER_MS);
    return () => clearTimeout(timer);
  }, [snapshot.settleEpoch, progressMissing]);

  useEffect(() => {
    if (snapshot.isIndexing) setHidden(false);
  }, [snapshot.isIndexing]);

  const isComplete =
    !snapshot.isIndexing && completeVisible && snapshot.settleEpoch > 0;
  if (hidden || (!snapshot.isIndexing && !isComplete)) {
    return null;
  }

  const progress = snapshot.progress;
  return (
    <IndexingToast
      total={progress?.total ?? 0}
      indexed={progress?.indexed ?? 0}
      percentage={progress?.percentage ?? 0}
      isComplete={isComplete}
      onDismiss={() => setHidden(true)}
    />
  );
}
