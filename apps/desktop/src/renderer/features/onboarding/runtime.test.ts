import { describe, expect, it } from "vitest";

import type { ObsidianImportStatus } from "./types";
import {
  activateOnboardingRuntime,
  onboardingRuntimeDescriptor,
} from "./runtime";

const pendingStatus = {
  state: "pending",
  vault_path: "/vault-a",
  generation: 1,
} as ObsidianImportStatus;

describe("onboarding runtime activation", () => {
  it("exposes consistent metadata and mutates its memory state port", () => {
    expect(onboardingRuntimeDescriptor.id).toBe("onboarding");
    expect(onboardingRuntimeDescriptor.name).toBe("onboarding");
    expect(onboardingRuntimeDescriptor.activate).toBe(
      activateOnboardingRuntime,
    );

    const runtime = activateOnboardingRuntime();
    expect(runtime.id).toBe("onboarding");
    expect(runtime.name).toBe("onboarding");
    expect(runtime.getSnapshot()).toEqual({
      status: null,
      force: false,
      busy: false,
      error: null,
      dontAskAgain: false,
    });

    runtime.controller.setStatus(pendingStatus, true);
    runtime.controller.setBusy(true);
    runtime.controller.setError("failed");
    runtime.controller.setDontAskAgain(true);
    expect(runtime.getSnapshot()).toEqual({
      status: pendingStatus,
      force: true,
      busy: true,
      error: "failed",
      dontAskAgain: true,
    });

    runtime.reset();
    expect(runtime.getSnapshot()).toEqual({
      status: null,
      force: false,
      busy: false,
      error: null,
      dontAskAgain: false,
    });
    runtime.dispose();
  });

  it("fences state updates after dispose and stays idempotent", () => {
    const runtime = activateOnboardingRuntime();
    runtime.controller.setStatus(pendingStatus, true);
    runtime.dispose();
    runtime.dispose();
    runtime.controller.setStatus(null);
    runtime.controller.setBusy(true);
    runtime.reset();
    expect(runtime.getSnapshot().status).toBeNull();
    expect(runtime.getSnapshot().busy).toBe(false);
  });
});
