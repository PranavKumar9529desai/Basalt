/**
 * Witness the graph timelapse: probe first, record second.
 *
 * The frame probe measures the run; the video shows it. Neither is evidence for
 * the other — recording perturbs timing, so the probe's numbers are never
 * quoted from the recorded window, and the video is never read as a benchmark.
 *
 *   PORT=1465 BASALT_CDP_PORT=9333 bun run agent:run \
 *     scripts/agent/scenarios/graph-witness.ts \
 *     --vault /path/to/1k-vault --out /tmp/basalt-graph-witness
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { arg } from "../args";
import { check, report } from "../checks";
import { resolveArtifactPath } from "../instance";
import { retryingCall, session } from "../session";
import { findFfprobe, record } from "../witness";

interface GraphState {
  open: boolean;
  nodeCount?: number;
  alpha?: number | null;
  settled?: boolean;
}

interface ProbeRun {
  steps: unknown[];
}

interface FfprobeResult {
  format?: { duration?: string };
  streams?: Array<{ nb_frames?: string; width?: number; height?: number }>;
}

const started = Date.now();
const api = await session();
await api.cdp.send("Page.bringToFront");

const outDir = arg("out") || resolveArtifactPath("graph-witness");
mkdirSync(outDir, { recursive: true });
const vault = arg("vault") || process.env.BASALT_VAULT_1K;

// --- Probe window: numbers come from here, before any recording starts. ---
// An explicit --vault selects a fixture; otherwise the active graph is used.
if (vault) {
  const switched = await retryingCall<{ path: string; switched: boolean }>(
    api,
    "vault_switch",
    { path: vault },
    90_000,
  );
  check("vault ready", switched.switched || typeof switched.path === "string");
}

const opened = await retryingCall<{ tabId: string }>(api, "graph_open");
check("graph opened", typeof opened.tabId === "string" && opened.tabId.length > 0);

let state: GraphState = { open: false };
const settleDeadline = Date.now() + 120_000;
while (Date.now() < settleDeadline) {
  state = await retryingCall<GraphState>(api, "graph_state");
  if (
    state.open &&
    (state.nodeCount ?? 0) >= 500 &&
    (state.settled === true || (state.alpha ?? 1) <= 0.002)
  ) {
    break;
  }
  await delay(250);
}
check(
  "settled full graph before probing",
  state.open && (state.nodeCount ?? 0) >= 500,
  JSON.stringify(state),
);

const measured = await retryingCall<ProbeRun>(api, "frame_probe", {
  surface: "app",
  action: "press:graph:animate",
  ms: 250,
});
check("animation probed before recording", (measured.steps?.length ?? 0) > 0);

// --- Recording window: the picture, not the measurement. ---
const recording = record(api.cdp, {
  outDir,
  maxWidth: Number(arg("max-width", "1280")),
  maxDurationMs: 15_000,
});
recording.mark("animation start");
await retryingCall(api, "frame_probe", {
  surface: "app",
  action: "press:graph:animate",
  ms: 120,
});
await delay(250);
recording.mark("early reveal");
await delay(500);
recording.mark("mid reveal");
await delay(1_000);
recording.mark("late reveal");
const video = await recording.stop();

// --- Verdict: assert the artifact, using the highest seam available. ---
check("video exists", existsSync(video.video) && statSync(video.video).size > 10_000, video.video);
check("poster is non-blank", existsSync(video.poster) && statSync(video.poster).size > 10_000, video.poster);
check("report exists", existsSync(video.report));

const probe = spawnSync(
  findFfprobe(),
  [
    "-v",
    "error",
    "-show_entries",
    "format=duration:stream=nb_frames,width,height",
    "-of",
    "json",
    video.video,
  ],
  { encoding: "utf8" },
);
check("ffprobe reads the video", probe.status === 0, probe.stderr?.trim());
if (probe.status === 0) {
  let decoded: FfprobeResult;
  try {
    decoded = JSON.parse(probe.stdout) as FfprobeResult;
  } catch {
    decoded = {};
  }
  const frames = Number(decoded.streams?.[0]?.nb_frames ?? 0);
  const durationMs = Number(decoded.format?.duration ?? 0) * 1_000;
  // Long gaps are encoded as repeated 100ms segments to keep ffmpeg's pacing,
  // so the file carries more frames than were captured, bounded by its duration.
  const maxFrames = video.frameCount + Math.ceil(video.durationMs / 100) + 2;
  check(
    "ffprobe frame count matches captures",
    frames >= video.frameCount && frames <= maxFrames,
    `${frames} encoded vs ${video.frameCount} captured (bound ${maxFrames})`,
  );
  check(
    "ffprobe duration matches the capture span",
    Math.abs(durationMs - video.durationMs) <= 500,
    `${Math.round(durationMs)}ms encoded vs ${video.durationMs}ms captured`,
  );
}

const timestamps = video.frameTimestampsMs;
check("captured at least one frame", timestamps.length > 0, `${timestamps.length} frames`);
check(
  "frame timestamps are monotonic",
  timestamps.every((value, index) => index === 0 || value >= timestamps[index - 1]!),
  JSON.stringify(timestamps.slice(0, 12)),
);
const marks = video.markers.map((marker) => marker.atMs);
check(
  "markers are monotonic",
  marks.every((value, index) => index === 0 || value >= marks[index - 1]!),
  JSON.stringify(video.markers),
);
check(
  "markers fall inside the duration",
  video.markers.length > 0 && marks.every((value) => value >= 0 && value <= video.durationMs + 500),
  JSON.stringify({ durationMs: video.durationMs, marks }),
);

console.log(`video  ${video.video}`);
console.log(`poster ${video.poster}`);
console.log(`report ${video.report}`);
process.exitCode = report(
  "graph.witness",
  Date.now() - started,
);
