// Seam: the committed .wasm files are the exact bytes the renderer loads via
// `?init`. These tests observe those bytes directly — no Rust build, no worker,
// no host — so a rebuild that silently ships a larger or non-SIMD artifact fails.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const artifact = (relative: string): string =>
  fileURLToPath(new URL(relative, import.meta.url));

const GRAPH = artifact(
  "../../apps/desktop/src/renderer/features/graph/components/graph_sim.wasm",
);
const FRONTMATTER = artifact(
  "../../apps/desktop/src/renderer/features/editor/components/frontmatter.wasm",
);

// Byte counts of the two committed artifacts before the size pass (571ae16c).
// After the pass: 38,020 B graph / 229,809 B frontmatter (see README).
// The frontmatter ceiling was raised from 360,711 B when the canonical
// subpath/link rules moved into the artifact: NFC normalization (heading
// matching, link targets) links unicode-normalization's table data, roughly
// 135 KB. That is a deliberate correctness cost (ADR-0145), not drift; the
// graph baseline is unchanged.
const BASELINE = { graph: 51324, frontmatter: 505000 } as const;

describe("committed WASM artifacts", () => {
  it("ships both engines smaller than the pre-size-pass baseline", () => {
    expect(readFileSync(GRAPH).byteLength).toBeLessThan(BASELINE.graph);
    expect(readFileSync(FRONTMATTER).byteLength).toBeLessThan(BASELINE.frontmatter);
  });

  it("keeps the graph artifact SIMD128 after post-processing", () => {
    const verify = fileURLToPath(new URL("graph-wasm/verify.mjs", import.meta.url));
    const output = execFileSync(process.execPath, [verify], { encoding: "utf8" });
    expect(output).toContain("simd128 build confirmed");
    expect(output).toContain("OK: wasm graph produces finite");
  });
});
