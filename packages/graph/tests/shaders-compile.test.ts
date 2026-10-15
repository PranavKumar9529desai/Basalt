import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

import * as Shaders from "../src/shaders";

describe("graph shaders compilation", () => {
  it("compiles all vertex and fragment shaders without errors", () => {
    const glslang = spawnSync("which", ["glslangValidator"]);
    if (glslang.status !== 0) {
      // glslangValidator not available in this test environment
      return;
    }

    const entries = Object.entries(Shaders).filter(
      ([, val]) =>
        typeof val === "string" && val.startsWith("#version 300 es"),
    );

    expect(entries.length).toBeGreaterThanOrEqual(10);

    for (const [name, src] of entries) {
      const stage = name.includes("VERT") ? "vert" : "frag";
      const proc = spawnSync(
        "glslangValidator",
        ["--stdin", "-S", stage, "-C"],
        {
          input: src,
          encoding: "utf-8",
        },
      );

      if (proc.status !== 0) {
        throw new Error(
          `Shader ${name} failed compilation:\n${proc.stdout}\n${proc.stderr}`,
        );
      }
      expect(proc.status).toBe(0);
    }
  });
});
