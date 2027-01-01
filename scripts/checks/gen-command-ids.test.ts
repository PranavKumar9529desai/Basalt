import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  commandIdsDrift,
  manifestCommandIds,
  renderCommandIdsFile,
} from "./gen-command-ids";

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

describe("gen-command-ids --check mode", () => {
  const script = fileURLToPath(new URL("./gen-command-ids.ts", import.meta.url));

  it("reports missing and stale generated modules without writing", () => {
    expect(commandIdsDrift(null, "expected")).toContain("missing");
    expect(commandIdsDrift("stale", "expected")).toContain("out of date");
    expect(commandIdsDrift("expected", "expected")).toBeNull();
  });

  it("passes against the committed generated module in check mode", () => {
    const result = spawnSync("bun", [script, "--check"], {
      cwd: fileURLToPath(new URL("../../", import.meta.url)),
      encoding: "utf8",
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("gen-command-ids: OK");
  });
});
