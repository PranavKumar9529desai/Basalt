import { describe, expect, it } from "vitest";
import {
  commandIconProblems,
  iconRegistryProblems,
  type CommandIconCoverage,
  type IconRegistrySnapshot,
} from "./check-command-icons";

const snapshot = (overrides: Partial<IconRegistrySnapshot> = {}): IconRegistrySnapshot => ({
  geometry: [["TABLER_GLYPHS", { folder: [], bookmark: [] }]],
  semantic: [["COMMAND_ICON_GLYPHS", { folder: "folder" }]],
  commandTargets: { folder: "folder" },
  aliases: [["IconFolder", "folder"]],
  resolves: (name) => ["folder", "bookmark", "IconFolder"].includes(name),
  ...overrides,
});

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

describe("icon registry uniqueness", () => {
  it("reports duplicate geometry across source tables", () => {
    expect(
      iconRegistryProblems(
        snapshot({
          geometry: [
            ["TABLER_GLYPHS", { folder: [] }],
            ["COMMAND_GLYPHS", { folder: [] }],
          ],
          semantic: [],
        }),
      ),
    ).toEqual(['Glyph "folder" is defined in both TABLER_GLYPHS and COMMAND_GLYPHS.']);
  });

  it("reports semantic names that shadow geometry or another semantic owner", () => {
    expect(
      iconRegistryProblems(
        snapshot({
          geometry: [
            ["TABLER_GLYPHS", { folder: [], bookmark: [], edit: [] }],
          ],
          semantic: [
            ["COMMAND_ICON_GLYPHS", { folder: "folder", edit: "pen-line" }],
            ["CUSTOM_ICON_ALIASES", { edit: "file-search" }],
          ],
          commandTargets: { folder: "folder", edit: "pen-line" },
        }),
      ),
    ).toEqual([
      'Semantic icon "edit" shadows glyph geometry in TABLER_GLYPHS.',
      'Semantic icon "edit" is owned by both COMMAND_ICON_GLYPHS and CUSTOM_ICON_ALIASES.',
    ]);
  });

  it("reports aliases that target unresolved icons", () => {
    expect(
      iconRegistryProblems(
        snapshot({ aliases: [["IconGhost", "ghost"]] }),
      ),
    ).toEqual(['Icon alias "IconGhost" targets unresolved icon "ghost".']);
  });

  it("passes a canonical registry", () => {
    expect(iconRegistryProblems(snapshot())).toEqual([]);
  });
});
