/**
 * Boot-safe runtime entry (ADR-0150): pure descriptor and activation only.
 * UI views remain behind the lazy `index.ts` entry.
 */
export interface OnboardingRuntimeActivation {
  readonly id: "onboarding";
  dispose(): void;
}

export interface OnboardingRuntimeDescriptor {
  readonly id: "onboarding";
  activate(): OnboardingRuntimeActivation;
}

export function activateOnboardingRuntime(): OnboardingRuntimeActivation {
  return {
    id: "onboarding",
    dispose() {},
  };
}

export const onboardingRuntimeDescriptor: OnboardingRuntimeDescriptor = {
  id: "onboarding",
  activate: activateOnboardingRuntime,
};
