import { expectSuccess } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";
import type {
  AssetInfo,
  AuditReport,
  CleanupResult,
  ReorganizeResult,
} from "../types";

/** Map one `get_assets`/`get_asset_audit` wire row to `AssetInfo`. */
export function toAssetInfo(raw: {
  path: string;
  file_name: string;
  file_type: string;
  mime_type: string;
  size_bytes: number;
  content_hash: string;
  width: number | null;
  height: number | null;
  embeds_by: string[];
  linked_by: string[];
}): AssetInfo {
  return {
    ...raw,
    file_type: raw.file_type as AssetInfo["file_type"],
    size_bytes: Number(raw.size_bytes),
  };
}

/** Fetch every non-markdown asset tracked in the vault. */
export const fetchAssets = (): Promise<AssetInfo[]> =>
  getViewEndpoints()
    .queries.get_assets()
    .then(expectSuccess)
    .then((rows) => rows.map(toAssetInfo));

/** Fetch the asset audit report (duplicates, orphans, sizes). */
export const fetchAssetAudit = (): Promise<AuditReport> =>
  getViewEndpoints()
    .queries.get_asset_audit()
    .then(expectSuccess)
    .then((report) => ({
      ...report,
      assets: report.assets.map(toAssetInfo),
    }));

/** Delete orphaned assets + consolidate duplicates. Returns counts. */
export const cleanupAssets = (): Promise<CleanupResult> =>
  getViewEndpoints().queries.cleanup_assets().then(expectSuccess);

/** Bulk-reorganize all attachments per current org/naming rules. */
export const reorganizeAssets = (): Promise<ReorganizeResult> =>
  getViewEndpoints().queries.reorganize_assets().then(expectSuccess);
