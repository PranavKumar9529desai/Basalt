import { describe, expect, it } from "vitest";
import {
  countActions,
  exitCodeForVerdict,
  fixtureFiles,
  fixtureHash,
  parseRunArgs,
  parseViolatedProperties,
  verdictForExit,
} from "./run-lib";

describe("pbt run-lib", () => {
  it("fixture vault is deterministic and hash-sensitive", () => {
    const files = fixtureFiles();
    expect(files.map((file) => file.path)).toContain("alpha.md");
    expect(fixtureHash(files)).toBe(fixtureHash(fixtureFiles()));
    const tampered = files.map((file) =>
      file.path === "alpha.md" ? { ...file, content: `${file.content}x` } : file,
    );
    expect(fixtureHash(tampered)).not.toBe(fixtureHash(files));
  });

  it("maps Bombadil exits to verdicts and process exit codes", () => {
    expect(verdictForExit(0)).toBe("pass");
    expect(verdictForExit(2)).toBe("violation");
    expect(verdictForExit(1)).toBe("infra");
    expect(verdictForExit(null)).toBe("infra");
    expect(exitCodeForVerdict("pass")).toBe(0);
    expect(exitCodeForVerdict("violation")).toBe(2);
    expect(exitCodeForVerdict("infra")).toBe(1);
  });

  it("parses violated properties and counts logged actions", () => {
    const log = [
      "00:01.234 probe()",
      "tabCountsAgree was violated:",
      "00:02.345 probe()",
      "tabCountsAgree was violated:",
      "activeNoteAgrees was violated:",
    ].join("\n");
    expect(parseViolatedProperties(log)).toEqual(["tabCountsAgree", "activeNoteAgrees"]);
    expect(countActions(log)).toBe(2);
  });

  it("parses run args with defaults and clamped attempts", () => {
    expect(parseRunArgs([])).toEqual({
      spec: "scripts/pbt/specification.ts",
      timeLimit: "60s",
      instance: "pbt-run",
      attempts: 3,
      shrink: false,
    });
    expect(
      parseRunArgs(["--spec", "x.ts", "--time-limit=15s", "--instance", "i1", "--shrink"]),
    ).toEqual({ spec: "x.ts", timeLimit: "15s", instance: "i1", attempts: 3, shrink: true });
    expect(parseRunArgs(["--attempts", "9"]).attempts).toBe(3);
    expect(parseRunArgs(["--attempts", "2"]).attempts).toBe(2);
  });
});