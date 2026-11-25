/**
 * Witness the unified sash: probe the drag first, then record the motion.
 *
 *   BASALT_CDP_PORT=9223 bun run agent:run scripts/agent/scenarios/sash-witness.ts
 */
import { existsSync, statSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { arg } from "../args";
import { check, report } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureElement } from "../screenshot";
import { session } from "../session";
import { record } from "../witness";

const started = Date.now();
const api = await session();
await api.cdp.send("Page.bringToFront");
const outDir = arg("out") || resolveArtifactPath("sash-witness");

await api.call("frame_probe", {
  surface: "sash",
  action: "press:workspace:preset-split",
  budgetMs: 4000,
});

const measured = await api.call("frame_probe", {
  surface: "sash",
  action: "drag:10:6",
  budgetMs: 4000,
});
check("drag probed before recording", (measured.steps ?? []).length >= 8);

const recording = record(api.cdp, {
  outDir,
  maxWidth: 1280,
  maxDurationMs: 8_000,
});

recording.mark("before drag");
await api.call("frame_probe", {
  surface: "sash",
  action: "drag:18:7",
  budgetMs: 4000,
});
recording.mark("after drag");
await delay(400);
await api.call("frame_probe", {
  surface: "sash",
  action: "drag:18:-7",
  budgetMs: 4000,
});
recording.mark("returned");
await delay(300);

const video = await recording.stop();
check("video exists", existsSync(video.video) && statSync(video.video).size > 10_000, video.video);
check("poster is non-blank", existsSync(video.poster) && statSync(video.poster).size > 10_000, video.poster);
check("report exists", existsSync(video.report));

const shot = await captureElement(api.cdp, "body", resolveArtifactPath("sash-final.png"), {
  margin: 0,
  scale: 1,
});
check("final screenshot exists", shot.bytes > 10_000, shot.path);

process.exitCode = report("sash.witness", Date.now() - started);
