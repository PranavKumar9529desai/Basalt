export type {
  DocumentItem,
  DocumentItemScan,
  DocumentItemScanner,
  RailActiveContext,
  RailAnchor,
  RailConfig,
  RailItem,
  RailProvider,
  RailProviderContext,
  RailSnapshot,
} from "./types";
export { EMPTY_RAIL_SNAPSHOT } from "./types";
export {
  buildRailSnapshot,
  resolveActiveRailItem,
} from "./model";
export { headingsRailProvider } from "./providers";
export {
  RAIL_DEBOUNCE_MS,
  RailController,
  railControllerFor,
  railExtension,
} from "./controller";
