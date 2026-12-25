// Native UI entry for the bases feature (no React).
export { createBasesView, mountBasesView } from "./components/native/basesView";
export type {
  NativeBasesViewOptions,
  NativeBasesViewHandle,
} from "./components/native/basesView";
export { basesCommandDeclarations, setBaseOpener } from "./lib/commands";
export {
  configureBasesHost,
  basesHost,
  requireBasesEndpoints,
  basesServices,
  type BasesHostPort,
} from "./lib/basesHost";
