import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ObsidianImportStatus } from "./types";

const mockPlan = vi.fn();
const mockApply = vi.fn();
const mockDismiss = vi.fn();

vi.mock("@workspace/platform", () => ({
  queries: {
    plan_obsidian_import: (...args: unknown[]) => mockPlan(...args),
    apply_obsidian_import: (...args: unknown[]) => mockApply(...args),
    dismiss_obsidian_import: (...args: unknown[]) => mockDismiss(...args),
  },
  expectSuccess: <T>(res: { ok: boolean; value?: T; error?: unknown }): T => {
    if (!res.ok) throw new Error(String(res.error));
    return res.value as T;
  },
}));

import { requestObsidianImport, useOnboardingStore } from "./store";

const PENDING_STATUS: ObsidianImportStatus = {
  state: "pending",
  vault_path: "/vault-a",
  generation: 1,
  counts: {
    settings: 1,
    bookmarks: 0,
    appearance: 0,
    hotkeys: 0,
    snippets: 0,
  },
  details: [],
} as unknown as ObsidianImportStatus;

describe("useOnboardingStore.reset", () => {
  beforeEach(() => {
    mockPlan.mockReset();
    mockApply.mockReset();
    mockDismiss.mockReset();
    useOnboardingStore.getState().reset();
  });

  it("clears all vault-scoped onboarding state", () => {
    const store = useOnboardingStore.getState();
    store.setStatus(PENDING_STATUS, true);
    store.setBusy(true);
    store.setError("failed");
    store.setDontAskAgain(true);

    store.reset();

    const next = useOnboardingStore.getState();
    expect(next.status).toBeNull();
    expect(next.force).toBe(false);
    expect(next.busy).toBe(false);
    expect(next.error).toBeNull();
    expect(next.dontAskAgain).toBe(false);
  });

  it("drops an in-flight requestObsidianImport response when reset runs before it resolves", async () => {
    let resolvePlan!: (value: unknown) => void;
    mockPlan.mockReturnValue(
      new Promise((resolve) => {
        resolvePlan = resolve;
      }),
    );

    const pending = requestObsidianImport(true);
    useOnboardingStore.getState().reset();
    resolvePlan({ ok: true, value: PENDING_STATUS });

    expect(await pending).toBeNull();
    expect(useOnboardingStore.getState().status).toBeNull();
    expect(useOnboardingStore.getState().error).toBeNull();
  });
});
