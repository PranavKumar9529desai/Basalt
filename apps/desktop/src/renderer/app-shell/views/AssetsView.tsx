import { AssetsBrowser } from "../../features/assets";
import { openNote } from "../../shared/actions/workspaceActions";

/**
 * Assets view — the right dock's registered view.
 * Self-contained: reads its own store, fetches data on mount. Opening an
 * asset goes through the shared `openNote` dispatch, so media opens in the
 * asset leaf and everything else goes to the OS.
 */
export function AssetsView() {
  return <AssetsBrowser onOpen={(path) => void openNote(path)} />;
}
