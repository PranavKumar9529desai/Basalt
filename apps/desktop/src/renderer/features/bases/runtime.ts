/**
 * Boot-safe runtime entry (ADR-0150): pure bases table/filter controller and
 * activation. React views, picker/icon UI, and endpoint persistence stay
 * behind the lazy `index.ts` entry.
 */
import {
  createBasesRuntimeController,
  type BasesRuntimeController,
  type BasesRuntimeOptions,
} from "./lib/basesRuntime";
import type {
  BaseResult,
  ExtendedBaseConfigPatch,
  FilterGroupNode,
} from "./types";

export type {
  BasesPatchPort,
  BasesRuntimeController,
  BasesRuntimeOptions,
} from "./lib/basesRuntime";
export {
  createBasesFeatureState,
  installBasesFeatureState,
  type BasesFeatureState,
} from "./lib/basesFeatureState";
export { configureBasesHost as bindBasesHost } from "./lib/basesHost";
export { basesCommandDeclarations as createBasesCommandDeclarations } from "./lib/commands";

export interface BasesRuntimeActivation {
  readonly id: "bases";
  readonly name: "bases";
  readonly controller: BasesRuntimeController;
  getResult(): BaseResult | null;
  setResult(result: BaseResult | null): void;
  getView(): string | undefined;
  setView(view: string | undefined): void;
  getFilter(): FilterGroupNode;
  parseFilter(raw: unknown): FilterGroupNode;
  serializeFilter(group?: FilterGroupNode): unknown;
  validateExpression(expression: string): string | null;
  patchViewField(
    patch: ExtendedBaseConfigPatch,
    view?: string,
  ): string | undefined;
  patch(
    path: string,
    patch: ExtendedBaseConfigPatch,
    expectedRev?: string | null,
  ): Promise<unknown>;
  reset(): void;
  dispose(): void;
}

export interface BasesRuntimeDescriptor {
  readonly id: "bases";
  readonly name: "bases";
  activate(options?: BasesRuntimeOptions): BasesRuntimeActivation;
}

export function activateBasesRuntime(
  options?: BasesRuntimeOptions,
): BasesRuntimeActivation {
  const controller = createBasesRuntimeController(options);
  return {
    id: "bases",
    name: "bases",
    controller,
    getResult: () => controller.getResult(),
    setResult: (result) => controller.setResult(result),
    getView: () => controller.getView(),
    setView: (view) => controller.setView(view),
    getFilter: () => controller.getFilter(),
    parseFilter: (raw) => controller.parseFilter(raw),
    serializeFilter: (group) => controller.serializeFilter(group),
    validateExpression: (expression) =>
      controller.validateExpression(expression),
    patchViewField: (patch, view) => controller.patchViewField(patch, view),
    patch: (path, patch, expectedRev) =>
      controller.patch(path, patch, expectedRev),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const basesRuntimeDescriptor: BasesRuntimeDescriptor = Object.freeze({
  id: "bases",
  name: "bases",
  activate: activateBasesRuntime,
});
