/**
 * Asset format classification for the frontend.
 *
 * The data lives in `asset-formats.generated.ts`, which is generated from
 * `crates/basalt-types/src/asset_format.rs` (the one capability table). Nothing
 * here decides a format set: this module only adapts the table to the questions
 * the UI asks.
 *
 * Two distinct questions, two distinct answers:
 *
 * - `classifyMediaExtension` — *what is it* (icon, viewer kind, grouping).
 * - `assetSurface` — *where does it open*: `in-app` when a registered view
 *   renders it, `system` when the OS default handler does. A format can be
 *   `image` and still be `system` (TIFF has no decoder in this renderer), so
 *   callers must not infer one from the other.
 */

import { extensionOf } from "@workspace/utils";
import {
  ASSET_FORMATS,
  IN_APP_ASSET_EXTENSIONS,
  UNKNOWN_MIME,
  type AssetKind,
  type AssetSurface,
} from "./asset-formats.generated";

export type { AssetKind, AssetSurface };

/**
 * Extensions an in-app view claims, dot-prefixed — the `extensions` list the
 * asset leaf registers with the view registry.
 */
export const ASSET_VIEW_EXTENSIONS: string[] = [...IN_APP_ASSET_EXTENSIONS];

/** Classify an extension (any case, no dot) into a format kind. */
export function classifyMediaExtension(ext: string): AssetKind {
  return ASSET_FORMATS[ext.toLowerCase()]?.kind ?? "other";
}

/** Where an extension opens; unknown extensions go to the OS. */
export function assetSurface(ext: string): AssetSurface {
  return ASSET_FORMATS[ext.toLowerCase()]?.surface ?? "system";
}

/** MIME type for an extension, `application/octet-stream` when unknown. */
export function assetMimeType(ext: string): string {
  return ASSET_FORMATS[ext.toLowerCase()]?.mime ?? UNKNOWN_MIME;
}

/** True when a path is rendered by an in-app view rather than the OS. */
export function isInAppAsset(path: string): boolean {
  return assetSurface(extensionOf(path)) === "in-app";
}
