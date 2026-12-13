import { describe, expect, it } from "vitest";
import { basesBenchSpec } from "./benchmark";

describe("bases benchmark spec", () => {
  it("defines tiered row scales and required phases for basesBenchSpec", () => {
    expect(basesBenchSpec.tiers.map((tier) => tier.id)).toEqual([
      "50-rows",
      "200-rows",
      "500-rows",
    ]);
    expect(basesBenchSpec.phases.map((phase) => phase.id)).toEqual([
      "open-cold",
      "search-filter",
      "switch-cards",
    ]);
  });
});
