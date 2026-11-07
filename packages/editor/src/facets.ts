/**
 * Editor facets — the pure seam through which the feature layer injects
 * runtime behaviour into the editor. Kept in its own module so
 * `packages/editor` stays decoupled from any app state.
 */
import { Facet } from "@codemirror/state";
import type { OpenExternalLinkFn } from "./types";

/** Resolve an embed target (`![[file]]`) to a loadable asset URL.
 * Injected by the feature layer so `packages/editor` stays pure. */
export const resolveAssetFacet = Facet.define<
  ((target: string) => string | null) | undefined,
  ((target: string) => string | null) | undefined
>({ combine: (values) => values[0] });

/** What a wikilink target names: a note, a folder, or nothing in the vault.
 *
 * Folder links are a Basalt extension over Obsidian (`[[docs/]]` reveals the
 * folder instead of opening a note), so they must be visually distinguishable
 * from note links — resolved by the host's link-identity table, never by
 * sniffing trailing slashes or extensions on this side. */
export type LinkTargetKind = "note" | "folder" | "unresolved";

/** Classify a wikilink target (`"Folder/"`, `"Note"`, …). Injected by the
 * feature layer so `packages/editor` stays pure; absent = "unresolved", which
 * paints note-link styling. */
export const linkTargetKindFacet = Facet.define<
  ((target: string) => LinkTargetKind) | undefined,
  ((target: string) => LinkTargetKind) | undefined
>({ combine: (values) => values[0] });

/** Open an external (http/https) URL in the system browser. Injected by the
 * feature layer so `packages/editor` stays pure. */
export const openExternalLinkFacet = Facet.define<
  OpenExternalLinkFn | undefined,
  OpenExternalLinkFn | undefined
>({ combine: (values) => values[0] });

/** Open a tag (`#tag` pill click) — the feature layer opens search prefilled
 * with `tag:<tag>`. Injected so `packages/editor` stays pure. */
export const openTagFacet = Facet.define<
  ((tag: string) => void) | undefined,
  ((tag: string) => void) | undefined
>({ combine: (values) => values[0] });

/** Render a saved drawing file to an SVG string for `![[drawing]]` embeds.
 * Injected by the feature layer so `packages/editor` stays pure. */
export const drawingSvgFacet = Facet.define<
  ((path: string) => Promise<string | null>) | undefined,
  ((path: string) => Promise<string | null>) | undefined
>({ combine: (values) => values[0] });

export interface LightboxImageItem {
  url: string;
  target: string;
  alt?: string;
  title?: string;
}

export type OpenImageLightboxFn = (
  items: LightboxImageItem[],
  initialIndex: number,
  sourceRect?: DOMRect,
) => void;

/** Open the image lightbox overlay for viewing/zooming embedded images. */
export const openImageLightboxFacet = Facet.define<
  OpenImageLightboxFn | undefined,
  OpenImageLightboxFn | undefined
>({ combine: (values) => values[0] });

export { openLinkFacet } from "./block-widgets/query-facets";
export type { OpenLinkFn } from "./block-widgets/query-types";
