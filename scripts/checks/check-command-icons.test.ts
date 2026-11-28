import { describe, expect, it } from "vitest";
import { commandIconProblems, type CommandIconCoverage } from "./check-command-icons";

const coverage: CommandIconCoverage = {
  resolves: (name) => ["save", "close"].includes(name),
  duplicateAliases: [],
};

describe("first-party command icon coverage", () => {
  it("names the command and the unresolved icon", () => {
    expect(
      commandIconProblems(
        [
          { id: "editor:save", icon: "save" },
          { id: "demo:ghost", icon: "bogus-icon" },
        ],
        coverage,
      ),
    ).toEqual(['Command "demo:ghost" names unresolved icon "bogus-icon".']);
  });

  it("reports a duplicate alias instead of letting one target win silently", () => {
    expect(
      commandIconProblems([], { ...coverage, duplicateAliases: ["IconX"] }),
    ).toEqual(['Duplicate icon alias "IconX" maps to more than one target.']);
  });

  it("passes when every declared icon resolves and aliases are unique", () => {
    expect(
      commandIconProblems(
        [{ id: "editor:save", icon: "save" }, { id: "demo:plain" }],
        coverage,
      ),
    ).toEqual([]);
  });
});
