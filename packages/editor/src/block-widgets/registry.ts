/**
 * Block-widget kernel public surface.
 *
 * Implementation lives by role: `contract.ts` (types and facets), `probe.ts`
 * (node arbitration), `data-plane.ts` (ref-counted shared loads) and
 * `kernel.ts` (widget lifecycle and invalidation). This module is a pure
 * façade so feature code and plugins keep one stable import site.
 */
export {
  blockHostFacet,
  blockShellClassFacet,
  blockWidgetSpecsFacet,
} from "./contract";
export type { BlockShellClassProvider } from "./contract";
export type {
  AnyBlockWidgetSpec,
  BlockHost,
  BlockLinkOpenOptions,
  BlockLinkTarget,
  BlockProbe,
  BlockSource,
  BlockUi,
  BlockWidgetSpec,
  DataRequest,
  DataState,
  Mounted,
  NoteEmbedContext,
} from "./contract";
export { handleBlockWidgetsNode } from "./probe";
export {
  blockWidgetKernel,
  blockWidgetsFor,
  defineBlockWidget,
  internalBlockCapabilities,
  invalidateBlockWidgets,
  invalidateBlockWidgetsForPaths,
  registerBlockWidget,
} from "./kernel";
