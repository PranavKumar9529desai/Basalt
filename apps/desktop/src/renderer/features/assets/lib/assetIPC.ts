import { expectSuccess, type AssetInfo } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";

/** Fetch every non-markdown asset tracked in the vault. */
export const fetchAssets = (): Promise<AssetInfo[]> =>
  getViewEndpoints().queries.get_assets().then(expectSuccess);
