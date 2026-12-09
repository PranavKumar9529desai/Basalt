import { describe, expect, it } from "vitest";
import {
  applyReachGate,
  countActions,
  exitCodeForVerdict,
  fixtureFiles,
  fixtureHash,
  parseRunArgs,
  parseViolatedProperties,
  traceReach,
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

  it("mines reach from trace mirror snapshots", () => {
    const row = (value: unknown) =>
      JSON.stringify({ snapshots: [{ name: "mirrorCell", value }] });
    const vacuous = [row(null), row({ probes: 3, notePath: null })].join("\n");
    expect(traceReach(vacuous)).toEqual({
      states: 2,
      mirrorStates: 1,
      maxProbes: 3,
      sawNote: false,
      maxLines: 0,
      loadedNote: false,
    });
    const reached = [
      row({ probes: 1, notePath: null, lines: 0 }),
      row({ probes: 5, notePath: "alpha.md", lines: 12 }),
    ].join("\n");
    expect(traceReach(reached).sawNote).toBe(true);
    expect(traceReach(reached).maxProbes).toBe(5);
    expect(traceReach(reached).maxLines).toBe(12);
    expect(traceReach(reached).loadedNote).toBe(true);
    const split = [row({ probes: 9, notePath: "alpha.md", lines: 0 }), row({ probes: 9, notePath: null, lines: 7 })].join(
      "\n",
    );
    expect(traceReach(split).sawNote).toBe(true);
    expect(traceReach(split).loadedNote).toBe(false);
    expect(traceReach("not json\n").states).toBe(1);
  });

  it("gates vacuous passes from trace reach", () => {
    const loaded = { states: 3, mirrorStates: 2, maxProbes: 4, sawNote: true, maxLines: 9, loadedNote: true };
    const vacuous = { ...loaded, loadedNote: false };
    expect(applyReachGate("pass", true, loaded)).toEqual({ verdict: "pass", error: null });
    expect(applyReachGate("pass", true, vacuous).verdict).toBe("infra");
    expect(applyReachGate("pass", false, loaded).verdict).toBe("infra");
    expect(applyReachGate("violation", false, vacuous).verdict).toBe("violation");
    const noMirror = { states: 5, mirrorStates: 0, maxProbes: 0, sawNote: false, maxLines: 0, loadedNote: false };
    expect(applyReachGate("pass", true, noMirror).verdict).toBe("pass");
  });

  it("rejects unknown flags and invalid instance ids", () => {
    expect(() => parseRunArgs(["--fixtur"])).toThrow(/unknown option/);
    expect(() => parseRunArgs(["--instance="])).toThrow(/invalid --instance/);
    expect(() => parseRunArgs(["--instance", "../../x"])).toThrow(/invalid --instance/);
    expect(parseRunArgs(["--fixture=false"]).fixture).toBe(false);
    expect(parseRunArgs(["--fixture=true"]).fixture).toBe(true);
  });

  it("parses run args with defaults and clamped attempts", () => {
    expect(parseRunArgs([])).toEqual({
      spec: "scripts/pbt/specification.ts",
      timeLimit: "60s",
      instance: "pbt-run",
      attempts: 3,
      shrink: false,
      fixture: false,
    });
    expect(parseRunArgs(["--fixture"]).fixture).toBe(true);
    expect(
      parseRunArgs(["--spec", "x.ts", "--time-limit=15s", "--instance", "i1", "--shrink"]),
    ).toEqual({
      spec: "x.ts",
      timeLimit: "15s",
      instance: "i1",
      attempts: 3,
      shrink: true,
      fixture: false,
    });
    expect(parseRunArgs(["--attempts", "9"]).attempts).toBe(3);
    expect(parseRunArgs(["--attempts", "2"]).attempts).toBe(2);
  });
});