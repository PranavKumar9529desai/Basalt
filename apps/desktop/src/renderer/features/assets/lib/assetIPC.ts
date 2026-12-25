import { expectSuccess, type AssetInfo, type EndpointTables } from "@workspace/platform";

/** Fetch every non-markdown asset tracked in the vault through injected endpoints. */
export const fetchAssets = (endpoints: EndpointTables): Promise<AssetInfo[]> =>
  endpoints.queries.get_assets().then(expectSuccess);
