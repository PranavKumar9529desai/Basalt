import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chooseEngine,
  FRAME_STEP_BUDGET_MS,
  GPU_MS_PER_NODE,
  measuredStepOverBudget,
  predictedGpuStepMs,
  probeGpuStepMs,
} from "./engineChoice";

describe("predictedGpuStepMs", () => {
  it("reproduces the measured ~140ms at 25k nodes", () => {
    expect(predictedGpuStepMs(25_000)).toBeCloseTo(140, 0);
    expect(GPU_MS_PER_NODE).toBe(0.0056);
  });

  it("clamps negative sizes to zero", () => {
    expect(predictedGpuStepMs(-5)).toBe(0);
  });
});

describe("chooseEngine (measured budget, not a node cutoff)", () => {
  const base = { edgeCount: 0, gpuSupported: true, userOverride: null };

  it("chooses GPU with a probe for small graphs", () => {
    const choice = chooseEngine({ ...base, nodeCount: 200 });
    expect(choice.engine).toBe("gpu");
    expect(choice.probe).toBe(true);
  });

  it("chooses GPU with a probe in the uncertainty zone near the budget", () => {
    // 10k nodes predicts 56ms — over one frame but within the probe zone, so
    // the user's own GPU gets measured instead of an arbitrary cutoff ruling.
    const choice = chooseEngine({ ...base, nodeCount: 10_000 });
    expect(choice.engine).toBe("gpu");
    expect(choice.probe).toBe(true);
    expect(choice.predictedGpuStepMs).toBeGreaterThan(FRAME_STEP_BUDGET_MS);
  });

  it("chooses the WASM worker decisively over budget at 25k", () => {
    const choice = chooseEngine({ ...base, nodeCount: 25_000, edgeCount: 75_000 });
    expect(choice.engine).toBe("wasm");
    expect(choice.probe).toBe(false);
    expect(choice.reason).toContain("140.0ms");
  });

  it("falls back to WASM when the GPU sim is unsupported", () => {
    const choice = chooseEngine({ ...base, nodeCount: 10, gpuSupported: false });
    expect(choice.engine).toBe("wasm");
    expect(choice.reason).toContain("unsupported");
  });

  it("honors explicit user overrides both ways", () => {
    expect(
      chooseEngine({ ...base, nodeCount: 25_000, userOverride: "gpu" }).engine,
    ).toBe("gpu");
    expect(
      chooseEngine({ ...base, nodeCount: 25_000, userOverride: "gpu" }).probe,
    ).toBe(false);
    expect(
      chooseEngine({ ...base, nodeCount: 10, userOverride: "wasm" }).engine,
    ).toBe("wasm");
    // An unsupported GPU still wins over a stale "gpu" override.
    expect(
      chooseEngine({
        ...base,
        nodeCount: 10,
        userOverride: "gpu",
        gpuSupported: false,
      }).engine,
    ).toBe("wasm");
  });
});

describe("measuredStepOverBudget", () => {
  it("compares against the frame budget", () => {
    expect(measuredStepOverBudget(8)).toBe(false);
    expect(measuredStepOverBudget(FRAME_STEP_BUDGET_MS)).toBe(false);
    expect(measuredStepOverBudget(56)).toBe(true);
    expect(measuredStepOverBudget(Number.NaN)).toBe(false);
  });
});

describe("probeGpuStepMs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("times step + readback and returns the delta", () => {
    let clock = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const sim = {
      step: () => {
        clock += 40;
      },
      readPositions: () => {
        clock += 2;
      },
    };
    expect(probeGpuStepMs(sim)).toBe(42);
  });

  it("returns null instead of throwing when the probe fails", () => {
    const sim = {
      step: () => {
        throw new Error("lost context");
      },
      readPositions: () => {},
    };
    expect(probeGpuStepMs(sim)).toBeNull();
  });
});
