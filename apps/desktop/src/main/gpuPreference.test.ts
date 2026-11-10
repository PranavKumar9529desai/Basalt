import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: {
    getPath: () => "/tmp",
    on: vi.fn(),
    commandLine: { appendSwitch: vi.fn() },
  },
}));

import { planGpu } from "./gpuPreference";

// There is no portable "use the fast GPU" switch: macOS has a flag, Linux pins a
// render node (plus ANGLE-GL on Wayland), Windows has nothing. These assertions
// are the contract for that, and they are what keeps a Linux-only hack from
// silently shipping as "cross-platform".
describe("planGpu", () => {
  it("adds nothing when the platform is allowed to choose", () => {
    const plan = planGpu("auto", "linux");
    expect(plan.switches).toEqual([]);
    expect(plan.renderNode).toBeNull();
  });

  it("pins the high-performance adapter on macOS", () => {
    const plan = planGpu("discrete", "darwin");
    expect(plan.switches).toEqual([["force_high_performance_gpu"]]);
  });

  it("does not pretend to force anything on Windows", () => {
    const plan = planGpu("discrete", "win32");
    expect(plan.switches).toEqual([]);
    expect(plan.note).toMatch(/Settings → Display → Graphics/);
  });

  it("never forces an adapter on Linux, where doing so breaks Wayland presentation", () => {
    // Measured: Chromium already picks the discrete adapter by itself, and
    // pinning one still trips the Wayland/Vulkan rejection and kills the window.
    const plan = planGpu("discrete", "linux");
    expect(plan.switches).toEqual([]);
    expect(plan.renderNode).toBeNull();
    expect(plan.note).toMatch(/Chromium picks the adapter/);
  });
});
