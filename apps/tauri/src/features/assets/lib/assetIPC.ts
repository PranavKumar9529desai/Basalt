import { invoke } from "@tauri-apps/api/core";
import type {
  AssetInfo,
  AuditReport,
  CleanupResult,
  ReorganizeResult,
} from "../types";

/** Fetch every non-markdown asset tracked in the vault. */
export const fetchAssets = (): Promise<AssetInfo[]> =>
  invoke<AssetInfo[]>("get_assets");

/** Fetch the asset audit report (duplicates, orphans, sizes). */
export const fetchAssetAudit = (): Promise<AuditReport> =>
  invoke<AuditReport>("get_asset_audit");

/** Delete orphaned assets + consolidate duplicates. Returns counts. */
export const cleanupAssets = (): Promise<CleanupResult> =>
  invoke<CleanupResult>("cleanup_assets");

/** Bulk-reorganize all attachments per current org/naming rules. */
export const reorganizeAssets = (): Promise<ReorganizeResult> =>
  invoke<ReorganizeResult>("reorganize_assets");
