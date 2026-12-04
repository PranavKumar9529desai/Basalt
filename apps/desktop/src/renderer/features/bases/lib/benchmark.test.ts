import { describe, expect, it } from "vitest";
import { basesBenchSpec, folderBaseBenchSpec } from "./benchmark";

describe("bases & folder-base benchmark specs", () => {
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

  it("defines tiered entry scales and required phases for folderBaseBenchSpec", () => {
    expect(folderBaseBenchSpec.tiers.map((tier) => tier.id)).toEqual([
      "50-entries",
      "200-entries",
      "500-entries",
    ]);
    expect(folderBaseBenchSpec.phases.map((phase) => phase.id)).toEqual([
      "open-cold",
      "switch-list",
      "sort-change",
      "search-filter",
    ]);
  });
});
