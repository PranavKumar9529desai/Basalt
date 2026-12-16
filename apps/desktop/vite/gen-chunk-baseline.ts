// @vitest-environment node
/**
 * Regenerate `chunkSccBaseline.json` from the emitted renderer dist:
 * `bun apps/desktop/vite/gen-chunk-baseline.ts` (run after
 * `bun run build:renderer`). Members are normalized chunk names; see
 * `normalizeChunkName` in `./chunkGraph` for the exact rule.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { normalizedCyclicSccs, parseEmittedGraph } from "./chunkGraph";

const here = path.dirname(fileURLToPath(import.meta.url));
const rendererDist = path.resolve(process.cwd(), "apps/desktop/dist/renderer");
const html = readFileSync(path.join(rendererDist, "index.html"), "utf8");
const graph = parseEmittedGraph(path.join(rendererDist, "assets"), html);
const baseline = { sccs: normalizedCyclicSccs(graph) };
const outPath = path.join(here, "chunkSccBaseline.json");
writeFileSync(outPath, `${JSON.stringify(baseline, null, 2)}\n`);
console.log(
  `chunkSccBaseline: ${baseline.sccs.length} cyclic SCC(s) from ${graph.files.length} files -> ${outPath}`,
);
