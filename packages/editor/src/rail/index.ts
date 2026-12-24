export type {
  DocumentItem,
  DocumentItemScan,
  DocumentItemScanner,
  RailActiveContext,
  RailAnchor,
  RailConfig,
  RailGroup,
  RailItem,
  RailProvider,
  RailProviderContext,
  RailRole,
  RailSection,
  RailSnapshot,
} from "./types";
export { EMPTY_RAIL_SNAPSHOT } from "./types";
export {
  buildRailSnapshot,
  railItemsOf,
  railItemVisible,
  resolveActiveRailItem,
} from "./model";
export { headingsRailProvider } from "./providers";
export {
  RAIL_DEBOUNCE_MS,
  RailController,
  railControllerFor,
  railExtension,
} from "./controller";
