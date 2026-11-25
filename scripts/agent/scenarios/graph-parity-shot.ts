/**
 * Capture the frozen graph parity fixture twice through the shipped WebGL
 * renderer and diff the two PNGs.
 *
 *   bun run agent:run scripts/agent/scenarios/graph-parity-shot.ts \
 *     [--out /tmp/basalt-graph-parity] [--url http://127.0.0.1:1425/parity.html]
 *
 * `--navigate` drives the connected page itself instead of opening a new
 * target. Use it only against a throwaway dev instance: the page is replaced.
 * Electron's browser target does not implement `Target.createTarget`, so the
 * throwaway-instance path is the fallback there.
 *
 * Writes `webgl-a.png`, `webgl-b.png`, `baseline.png`, and `diff.json` into the
 * output directory. The two captures come from separate page loads, so the
 * reported SSIM measures harness determinism; the baseline is the golden the
 * PIXI pass compares against.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { arg, flag } from "../args";
import { check, report } from "../checks";
import { openPage, type Cdp } from "../cdp";
import { resolveArtifactPath } from "../instance";
import { captureElement } from "../screenshot";
import { session } from "../session";
import { diffPngFiles } from "../../parity/diff";

interface ParityMeta {
  version: string;
  renderer: string;
  nodeCount: number;
  edgeCount: number;
  width: number;
  height: number;
  dpr: number;
  view: { scale: number; ox: number; oy: number };
  background: string;
  pick: number;
}

interface CaptureRun {
  meta: ParityMeta;
  path: string;
  bytes: number;
}

const started = Date.now();
const api = await session();

const out = arg("out") || resolveArtifactPath("graph-parity");
const vitePort = Number(process.env.PORT ?? 1425);
const base = arg("url") || `http://127.0.0.1:${vitePort}/parity.html`;
const url = `${base}${base.includes("?") ? "&" : "?"}parity=graph-v1`;
const navigate = flag("navigate");
mkdirSync(out, { recursive: true });

async function waitReady(page: Cdp): Promise<void> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    try {
      const state = await page.evaluate<{
        ready: boolean;
        error: string | null;
      }>(
        "({ ready: window.__parityReady === true, error: window.__parityError ?? null })",
      );
      if (state.error) throw new Error(`parity harness failed: ${state.error}`);
      if (state.ready) return;
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.startsWith("parity harness failed")
      ) {
        throw error;
      }
      // The page is navigating or its execution context was replaced; retry.
    }
    if (Date.now() > deadline) {
      throw new Error("parity harness did not become ready within 15s");
    }
    await delay(100);
  }
}

async function closePage(page: Cdp): Promise<void> {
  await page.send("Page.close", {}, 2_000).catch(() => {});
  page.close();
}

async function readMeta(page: Cdp): Promise<ParityMeta> {
  const raw = await page.evaluate<string>(
    "JSON.stringify(window.__parityMeta ?? null)",
  );
  const meta = JSON.parse(raw) as ParityMeta | null;
  if (!meta) throw new Error("parity page exposed no fixture metadata");
  return meta;
}

async function capturePage(page: Cdp, name: string): Promise<CaptureRun> {
  await waitReady(page);
  const meta = await readMeta(page);
  await page.evaluate("window.scrollTo(0, 0); true");
  const shot = await captureElement(
    page,
    "#parity-fixture",
    join(out, `${name}.png`),
    { margin: 0, scale: 2, timeoutMs: 5_000 },
  );
  return { meta, path: shot.path, bytes: shot.bytes };
}

async function captureRun(
  kind: "webgl" | "pixi",
  name: string,
  run: number,
): Promise<CaptureRun> {
  const target = `${url}&renderer=${kind}&run=${run}`;
  if (navigate) {
    await api.cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1_000,
      height: 700,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await api.cdp.send("Page.navigate", { url: target });
    return capturePage(api.cdp, name);
  }

  const page = await openPage(api.cdp.port, target);
  try {
    await page.send("Emulation.setDeviceMetricsOverride", {
      width: 1_000,
      height: 700,
      deviceScaleFactor: 1,
      mobile: false,
    });
    return await capturePage(page, name);
  } finally {
    await closePage(page);
  }
}

const wa = await captureRun("webgl", "webgl-a", 1);
const wb = await captureRun("webgl", "webgl-b", 2);
const pa = await captureRun("pixi", "pixi-a", 1);
const pb = await captureRun("pixi", "pixi-b", 2);
const webgl = diffPngFiles(wa.path, wb.path, 3);
const pixi = diffPngFiles(pa.path, pb.path, 3);
const ab = diffPngFiles(wa.path, pa.path, 3);
const baseline = join(out, "baseline.png");
copyFileSync(wa.path, baseline);

const reportPath = join(out, "diff.json");
writeFileSync(
  reportPath,
  JSON.stringify(
    {
      fixture: wa.meta,
      captures: {
        webgl: { a: wa.path, b: wb.path },
        pixi: { a: pa.path, b: pb.path },
        baseline,
      },
      webgl,
      pixi,
      ab,
      thresholds: { ssimMin: 0.999, changedPctMax: 0.1 },
    },
    null,
    2,
  ),
);

check(
  "webgl harness loaded",
  wa.meta.renderer === "webgl",
  JSON.stringify(wa.meta),
);
check(
  "pixi harness loaded",
  pa.meta.renderer === "pixi",
  JSON.stringify(pa.meta),
);
check(
  "fixture is the frozen 14-node / 18-edge graph",
  wa.meta.nodeCount === 14 &&
    wa.meta.edgeCount === 18 &&
    pa.meta.nodeCount === 14 &&
    pa.meta.edgeCount === 18,
  `${wa.meta.nodeCount} nodes, ${wa.meta.edgeCount} edges`,
);
check(
  "fixture declares a DPR-2 canvas",
  wa.meta.width > 0 && wa.meta.height > 0 && wa.meta.dpr === 2,
  `${wa.meta.width}x${wa.meta.height} @ ${wa.meta.dpr}x`,
);
const expectedWidth = wa.meta.width * wa.meta.dpr;
const expectedHeight = wa.meta.height * wa.meta.dpr;
check(
  "all captures match the declared pixel size",
  webgl.width === expectedWidth &&
    webgl.height === expectedHeight &&
    pixi.width === expectedWidth &&
    pixi.height === expectedHeight &&
    ab.width === expectedWidth &&
    ab.height === expectedHeight,
  `${webgl.width}x${webgl.height} / ${pixi.width}x${pixi.height}`,
);
check(
  "both renderers hit-test the centre node",
  wa.meta.pick === 0 && pa.meta.pick === 0,
  `webgl ${wa.meta.pick}, pixi ${pa.meta.pick}`,
);
check(
  "webgl runs are deterministic",
  webgl.ssim >= 0.999 && webgl.changedPct <= 0.1,
  `SSIM ${webgl.ssim.toFixed(6)}, changed ${webgl.changedPct.toFixed(3)}%, ` +
    `MAE ${webgl.meanAbsError.toFixed(3)}, p95 ${webgl.p95AbsError}`,
);
check(
  "pixi runs are deterministic",
  pixi.ssim >= 0.999 && pixi.changedPct <= 0.1,
  `SSIM ${pixi.ssim.toFixed(6)}, changed ${pixi.changedPct.toFixed(3)}%, ` +
    `MAE ${pixi.meanAbsError.toFixed(3)}, p95 ${pixi.p95AbsError}`,
);
check(
  "all captures wrote pixels",
  wa.bytes > 1_000 &&
    wb.bytes > 1_000 &&
    pa.bytes > 1_000 &&
    pb.bytes > 1_000,
  `${wa.bytes} / ${wb.bytes} / ${pa.bytes} / ${pb.bytes} B`,
);

console.log(
  `webgl SSIM ${webgl.ssim.toFixed(6)} · changed ${webgl.changedPct.toFixed(3)}% ` +
    `· MAE ${webgl.meanAbsError.toFixed(3)} · ${webgl.width}x${webgl.height}`,
);
console.log(
  `pixi  SSIM ${pixi.ssim.toFixed(6)} · changed ${pixi.changedPct.toFixed(3)}% ` +
    `· MAE ${pixi.meanAbsError.toFixed(3)} · ${pixi.width}x${pixi.height}`,
);
console.log(
  `A/B   SSIM ${ab.ssim.toFixed(6)} · changed ${ab.changedPct.toFixed(3)}% ` +
    `· MAE ${ab.meanAbsError.toFixed(3)} · p95 ${ab.p95AbsError}`,
);
console.log(`wrote ${wa.path}`);
console.log(`wrote ${wb.path}`);
console.log(`wrote ${pa.path}`);
console.log(`wrote ${pb.path}`);
console.log(`wrote ${baseline}`);
console.log(`wrote ${reportPath}`);

process.exitCode = report("graph.parity.ab", Date.now() - started);
