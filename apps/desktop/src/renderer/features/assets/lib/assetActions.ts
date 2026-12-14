import { getViewServices } from "@workspace/views";
import { cleanupAssets, reorganizeAssets } from "./assetIPC";

/**
 * Cleanup/reorganize actions for the Assets view. Both reload the pulled
 * rows afterwards through the caller's `onChanged` (the view's local pull),
 * so the mutation path stays inside the visible-view cycle.
 */

export async function runAssetCleanup(onChanged: () => void): Promise<void> {
  try {
    const failedPaths =
      (await getViewServices()?.workingCopies?.flushAllDirty()) ?? [];
    if (failedPaths.length > 0) {
      console.error(
        "[assets] cleanup aborted; failed to flush dirty working copies:",
        failedPaths,
      );
      return;
    }
    await cleanupAssets();
    onChanged();
  } catch (err) {
    console.error("[assets] cleanup failed:", err);
  }
}

export async function runAssetReorganize(
  onChanged: () => void,
): Promise<void> {
  try {
    await reorganizeAssets();
    onChanged();
  } catch (err) {
    console.error("[assets] reorganize failed:", err);
  }
}
