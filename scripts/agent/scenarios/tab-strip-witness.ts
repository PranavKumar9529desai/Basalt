/**
 * Witness the pane tab strip: close, open and reorder at roughly twenty tabs.
 * The probes establish the motion; this video is for visual sign-off.
 *
 *   bun run agent:run scripts/agent/scenarios/tab-strip-witness.ts \
 *     --out /tmp/basalt-tab-strip-witness
 */
import { existsSync, mkdirSync, statSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { arg } from "../args";
import { check, report } from "../checks";
import { resolveArtifactPath } from "../instance";
import { session } from "../session";
import { record } from "../witness";

const started = Date.now();
const api = await session();
await api.cdp.send("Page.bringToFront");

const outDir = arg("out") || resolveArtifactPath("tab-strip-witness");
mkdirSync(outDir, { recursive: true });
const note = arg("note") || "best note added here.md";

for (let i = 0; i < 15; i += 1) {
  await api.call("note_open", { path: note, mode: "tab" });
}
await delay(500);

const tabs = await api.call<{ items: unknown[] }>("list_tabs", { limit: 40 });
check("roughly twenty tabs are open", tabs.items.length >= 18, String(tabs.items.length));

const recording = record(api.cdp, {
  outDir,
  maxWidth: Number(arg("max-width", "1280")),
  maxDurationMs: 12_000,
});

recording.mark("before close");
await api.call("tab_close", { path: note, force: true });
await delay(400);
recording.mark("after close");

recording.mark("before open");
await api.call("note_open", { path: note, mode: "tab" });
await delay(400);
recording.mark("after open");

recording.mark("before reorder");
await api.call("tab_reflow_probe", { action: "reorder", ms: 80 });
await delay(400);
recording.mark("after reorder");

const video = await recording.stop();
check("video exists", existsSync(video.video) && statSync(video.video).size > 10_000, video.video);
check("poster is non-blank", existsSync(video.poster) && statSync(video.poster).size > 10_000, video.poster);
check("report exists", existsSync(video.report));
check("frames captured", video.frameCount > 0, String(video.frameCount));
check("markers recorded", video.markers.length >= 4, JSON.stringify(video.markers));

console.log(video.video);
process.exitCode = report("tab-strip-witness", Date.now() - started);
