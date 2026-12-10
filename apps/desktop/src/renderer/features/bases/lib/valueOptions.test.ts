import { describe, expect, it } from "vitest";
import { deriveValueOptions, type ValueOptionsRow } from "./valueOptions";

function row(path: string, cells: ValueOptionsRow["cells"]): ValueOptionsRow {
  return { path, cells };
}

function textRow(path: string, propertyId: string, value: string): ValueOptionsRow {
  return row(path, { [propertyId]: { type: "text", value } });
}

describe("deriveValueOptions suggestion gating", () => {
  it("offers no suggestions for the prose-shaped description property", () => {
    const options = deriveValueOptions({
      propertyId: "description",
      rows: [textRow("a.md", "description", "Write the spec")],
    });
    expect(options.editorKind).toBe("text");
    expect(options.values).toEqual([]);
  });

  it("offers no suggestions when distinct values exceed the cap", () => {
    const rows = Array.from({ length: 25 }, (_, i) =>
      textRow(`n${i}.md`, "mood", `m${i}`),
    );
    const options = deriveValueOptions({ propertyId: "mood", rows });
    expect(options.values).toEqual([]);
  });

  it("offers no suggestions when a value is prose-length", () => {
    const options = deriveValueOptions({
      propertyId: "mood",
      rows: [
        textRow("a.md", "mood", "short"),
        textRow("b.md", "mood", "a much longer free-form sentence value"),
      ],
    });
    expect(options.values).toEqual([]);
  });

  it("keeps suggestions for short closed value sets", () => {
    const options = deriveValueOptions({
      propertyId: "status",
      rows: [
        textRow("a.md", "status", "todo"),
        textRow("b.md", "status", "blocked"),
      ],
    });
    expect(options.editorKind).toBe("text");
    expect(options.values.map((option) => option.value)).toContain("blocked");
  });
});
