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
  blockWidgetSpecsFacet,
} from "./contract";
export type {
  AnyBlockWidgetSpec,
  BlockFrontmatterHost,
  BlockHost,
  BlockProbe,
  BlockSource,
  BlockUi,
  BlockWidgetSpec,
  DataRequest,
  DataState,
  Mounted,
} from "./contract";
export { blockBody, handleBlockWidgetsNode } from "./probe";
export type { BlockWidgetNodeResult } from "./probe";
export {
  blockWidgetKernel,
  blockWidgetsFor,
  defineBlockWidget,
  internalBlockView,
  invalidateBlockWidgets,
  registerBlockWidget,
} from "./kernel";
