/**
 * Boot-safe runtime entry (ADR-0150): pure onboarding controller + activation.
 * UI prompt/views remain behind the lazy `index.ts` entry.
 */
import {
  createOnboardingController,
  type OnboardingController,
  type OnboardingSnapshot,
} from "./lib/onboardingController";

export type {
  OnboardingController,
  OnboardingSnapshot,
} from "./lib/onboardingController";
export {
  createOnboardingPresentation,
  type OnboardingPresentation,
  type OnboardingState,
  type OnboardingStore,
} from "./store";

function createMemoryStatePort() {
  let snapshot: OnboardingSnapshot = {
    status: null,
    force: false,
    busy: false,
    error: null,
    dontAskAgain: false,
  };
  return {
    get: () => snapshot,
    update: (patch: Partial<OnboardingSnapshot>) => {
      snapshot = { ...snapshot, ...patch };
    },
  };
}

export interface OnboardingRuntimeActivation {
  readonly id: "onboarding";
  readonly name: "onboarding";
  readonly controller: OnboardingController;
  getSnapshot(): OnboardingSnapshot;
  reset(): void;
  dispose(): void;
}

export interface OnboardingRuntimeDescriptor {
  readonly id: "onboarding";
  readonly name: "onboarding";
  activate(): OnboardingRuntimeActivation;
}

export function activateOnboardingRuntime(): OnboardingRuntimeActivation {
  const controller = createOnboardingController(createMemoryStatePort());
  return {
    id: "onboarding",
    name: "onboarding",
    controller,
    getSnapshot: () => controller.getSnapshot(),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const onboardingRuntimeDescriptor: OnboardingRuntimeDescriptor = Object.freeze({
  id: "onboarding",
  name: "onboarding",
  activate: activateOnboardingRuntime,
});
