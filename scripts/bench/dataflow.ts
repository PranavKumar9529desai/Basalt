#!/usr/bin/env bun
/**
 * Dataflow read timings against a running, indexed vault.
 *
 *   bun scripts/bench/dataflow.ts --port 9222 --note notes/a.md
 *
 * Measures the owner-store reads that the tag/backlink panes perform after a
 * change batch. Run it against a benchmark build on the 25k fixture; dev-server
 * numbers are not quotable.
 */
import { connect } from "../agent/cdp";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function arg(name: string, fallback: string): string {
  const index = Bun.argv.indexOf(`--${name}`);
  return index >= 0 ? (Bun.argv[index + 1] ?? fallback) : fallback;
}

const port = Number(arg("port", "9222"));
const note = arg("note", "");
const reps = Number(arg("reps", "5"));
const vault = arg("vault", "");
const batch = Number(arg("batch", "0"));

const cdp = await connect({ port, waitMs: 1000 });
const result = (await cdp.evaluate(
  `(async () => {
    const median = (values) => {
      const sorted = [...values].sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length / 2)];
    };
    const timed = async (fn) => {
      const values = [];
      for (let i = 0; i < ${reps}; i++) {
        const start = performance.now();
        await fn();
        values.push(performance.now() - start);
      }
      return { p50: median(values), runs: values };
    };
    const tags = await timed(() => window.basalt.invoke("get_tag_counts"));
    const backlinks = ${JSON.stringify(note)}
      ? await timed(() =>
          window.basalt.invoke("get_backlinks", { path: ${JSON.stringify(note)} }),
        )
      : null;
    return { tags, backlinks };
  })()`,
  { awaitPromise: true, returnByValue: true },
)) as { tags: unknown; backlinks: unknown };

let batchResult: { paths: number; ms: number } | null = null;
if (vault && batch > 0) {
  const before = await cdp.evaluate(
    `window.basalt.invoke("get_tag_counts").then((rows) => rows.length)`,
    { awaitPromise: true, returnByValue: true },
  );
  const files = Array.from({ length: batch }, (_, index) =>
    join(vault, `dataflow-batch-${index}.md`),
  );
  for (let index = 0; index < files.length; index++) {
    writeFileSync(
      files[index]!,
      `---\ntags: [batch/${index}]\n---\n# Batch ${index}\n`,
    );
  }
  const start = performance.now();
  try {
    while (performance.now() - start < 15_000) {
      const after = await cdp.evaluate(
        `window.basalt.invoke("get_tag_counts").then((rows) => rows.length)`,
        { awaitPromise: true, returnByValue: true },
      );
      if (Number(after) >= Number(before) + batch) {
        batchResult = { paths: batch, ms: performance.now() - start };
        break;
      }
      await Bun.sleep(50);
    }
  } finally {
    for (const file of files) rmSync(file, { force: true });
  }
}

console.log(
  JSON.stringify(
    { port, note: note || null, reps, ...result, batch: batchResult },
    null,
    2,
  ),
);
await cdp.close();
