import { describe, expect, it } from "vitest";
import { manifestCommandIds, renderCommandIdsFile } from "./gen-command-ids";

describe("gen-command-ids manifest validation", () => {
  it("keeps first-seen manifest order", () => {
    expect(
      manifestCommandIds([{ id: "editor:save" }, { id: "tabs:close" }]),
    ).toEqual(["editor:save", "tabs:close"]);
  });

  it("names duplicate manifest ids instead of collapsing them", () => {
    expect(() =>
      manifestCommandIds([
        { id: "editor:save" },
        { id: "tabs:close" },
        { id: "editor:save" },
      ]),
    ).toThrow(/Duplicate command id\(s\) in manifest: "editor:save" \(2x\)\./);
  });

  it("renders the generated id module", () => {
    const source = renderCommandIdsFile(["editor:save", "tabs:close"]);
    expect(source).toContain(
      'export const COMMAND_IDS = [\n  "editor:save",\n  "tabs:close",\n] as const;',
    );
    expect(source).toContain(
      "export function isCommandId(value: string): value is CommandId {",
    );
  });
});
