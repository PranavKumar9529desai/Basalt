import { describe, expect, it } from "vitest";
import { runSurfaceSpec } from "./kernel";
import type { SurfaceSpec } from "./spec";

const makeSpec = (): SurfaceSpec => ({
  id: "test-surface",
  name: "Test Surface",
  tiers: [
    { id: "alpha", label: "Alpha" },
    { id: "beta", label: "Beta" },
  ],
  phases: [
    {
      id: "phase-1",
      label: "Phase 1",
      run: async () => 42,
    },
  ],
  setup: async () => ({}),
});

describe("tierFilter", () => {
  it("runs only the requested tiers when tierFilter is provided", async () => {
    const seen: string[] = [];
    const spec = makeSpec();
    spec.phases = [
      {
        id: "phase-1",
        label: "Phase 1",
        run: async ({ tier }) => {
          seen.push(tier.id);
          return 10;
        },
      },
    ];
    const result = await runSurfaceSpec(spec, {
      tierFilter: ["beta"],
      warmups: 0,
      samples: 1,
    });
    expect(seen).toEqual(["beta"]);
    expect(result.tiers.map((t) => t.id)).toEqual(["beta"]);
  });

  it("throws on an unknown tier id in tierFilter", async () => {
    await expect(
      runSurfaceSpec(makeSpec(), {
        tierFilter: ["nonexistent"],
        warmups: 0,
        samples: 1,
      }),
    ).rejects.toThrow(/unknown tier/i);
  });
});
