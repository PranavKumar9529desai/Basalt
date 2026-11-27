import { invoke } from "@workspace/platform";
import type {
  AssetInfo,
  AuditReport,
  CleanupResult,
  ReorganizeResult,
} from "../types";

/** Fetch every non-markdown asset tracked in the vault. */
export const fetchAssets = (): Promise<AssetInfo[]> =>
  invoke("get_assets");

/** Fetch the asset audit report (duplicates, orphans, sizes). */
export const fetchAssetAudit = (): Promise<AuditReport> =>
  invoke("get_asset_audit");

/** Delete orphaned assets + consolidate duplicates. Returns counts. */
export const cleanupAssets = (): Promise<CleanupResult> =>
  invoke("cleanup_assets");

/** Bulk-reorganize all attachments per current org/naming rules. */
export const reorganizeAssets = (): Promise<ReorganizeResult> =>
  invoke("reorganize_assets");
