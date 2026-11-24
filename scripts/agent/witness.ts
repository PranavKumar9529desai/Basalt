/**
 * Witness — script-side video recording of the running app's viewport.
 *
 * A still answers "what did it look like"; a video answers "what happened".
 * Frames stream to disk as they arrive — from the screencast, or from a
 * screenshot poll when the window stops compositing — never into memory and
 * never into an agent's context. ffmpeg then assembles them with their real
 * capture pacing. The protocol client is `./cdp`, the same one every agent
 * script borrows.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Cdp } from "./cdp";

/** Default bound on frame width; taller frames scale to keep their aspect. */
export const DEFAULT_MAX_WIDTH = 1280;
/** Default bound on a single recording. */
export const DEFAULT_MAX_DURATION_MS = 15_000;
/** JPEG quality passed to the screencast. */
export const DEFAULT_QUALITY = 78;

/** A frame shorter than this would make ffmpeg drop it. */
const MIN_FRAME_DURATION_S = 1 / 30;

export type StopReason = "stopped" | "duration-cap";

export interface Marker {
  label: string;
  /** Milliseconds since the first captured frame. */
  atMs: number;
}

/** A marker before the report is built, kept on one clock with the frames. */
interface PendingMarker {
  label: string;
  wallMs: number;
}

export interface WitnessReport {
  video: string;
  poster: string;
  report: string;
  /** Span between the first and last captured frame, in milliseconds. */
  durationMs: number;
  frameCount: number;
  /** Frames per second over that span, not the encode's frame rate. */
  captureRate: number;
  largestGapMs: number;
  bytes: number;
  maxWidth: number;
  stopReason: StopReason;
  /** Milliseconds since the first frame, one per captured frame. */
  frameTimestampsMs: number[];
  markers: Marker[];
}

export interface RecordingOptions {
  /** Directory for `video.mp4`, `poster.jpg`, `report.json` and the frame spool. */
  outDir: string;
  maxWidth?: number;
  maxDurationMs?: number;
  quality?: number;
  /** Keep the numbered frames after a successful encode. */
  keepFrames?: boolean;
}

export interface Recording {
  /** Name a moment on the recording's timeline; appears in the report. */
  mark(label: string): void;
  /** End the recording and encode. Returns the same promise as `done`. */
  stop(): Promise<WitnessReport>;
  /** Resolves when the recording ends, whether by `stop()` or the duration cap. */
  done: Promise<WitnessReport>;
}

/** What the CLI says when the duration bound — not the caller — ended a run. */
export function capStopMessage(seconds: number): string {
  return `Recording stopped at the ${seconds}s cap. Raise --seconds to capture a longer run.`;
}

/** Resolve the ffmpeg binary, allowing an explicit override for odd PATHs. */
export function findFfmpeg(): string | null {
  const candidate = process.env.BASALT_FFMPEG || "ffmpeg";
  const result = spawnSync(candidate, ["-version"], { encoding: "utf8" });
  if (result.error || result.status !== 0) return null;
  return candidate;
}

/** ffprobe usually ships beside ffmpeg; allow both overrides for odd PATHs. */
export function findFfprobe(): string {
  if (process.env.BASALT_FFPROBE) return process.env.BASALT_FFPROBE;
  const ffmpeg = process.env.BASALT_FFMPEG;
  if (ffmpeg && /(^|[\\/])ffmpeg(\.exe)?$/i.test(ffmpeg)) {
    return ffmpeg.replace(/(ffmpeg)(\.exe)?$/i, "ffprobe$2");
  }
  return "ffprobe";
}

/** The fix, not just the diagnosis — each platform's usual install command. */
export function ffmpegMissingMessage(): string {
  const install =
    process.platform === "darwin"
      ? "brew install ffmpeg"
      : process.platform === "win32"
        ? "winget install Gyan.FFmpeg"
        : "sudo apt install ffmpeg  (or: sudo pacman -S ffmpeg)";
  return (
    `Witness needs ffmpeg to encode video. Install it (${install}) ` +
    `or point BASALT_FFMPEG at an existing binary.`
  );
}

/** Raw gaps between consecutive capture timestamps, in seconds. */
export function frameGaps(timestamps: number[]): number[] {
  const gaps: number[] = [];
  for (let index = 1; index < timestamps.length; index += 1) {
    gaps.push(timestamps[index]! - timestamps[index - 1]!);
  }
  return gaps;
}

/**
 * Per-frame playback durations, one per captured frame. A frame is on screen
 * until the next one arrives, so its duration is the following gap; the final
 * frame gets a nominal duration. Clamped only against zero to keep real pacing.
 */
export function frameDurations(timestamps: number[]): number[] {
  if (timestamps.length === 0) return [];
  const durations: number[] = [];
  for (let index = 0; index < timestamps.length - 1; index += 1) {
    const gap = timestamps[index + 1]! - timestamps[index]!;
    durations.push(Number.isFinite(gap) && gap > 0 ? gap : MIN_FRAME_DURATION_S);
  }
  durations.push(MIN_FRAME_DURATION_S);
  return durations;
}

/** Honest capture statistics, read from the unclamped gaps. */
export function gapStats(
  timestamps: number[],
): { largestGapMs: number; captureRate: number } {
  const gaps = frameGaps(timestamps).filter((gap) => Number.isFinite(gap) && gap > 0);
  const span = (timestamps.at(-1) ?? 0) - (timestamps[0] ?? 0);
  return {
    largestGapMs: gaps.length > 0 ? Math.max(...gaps) * 1_000 : 0,
    captureRate:
      span > 0 && timestamps.length > 0 ? (timestamps.length - 1) / span : 0,
  };
}

/**
 * Long `duration` directives are emitted by the concat demuxer but collapsed
 * by the H.264 encoder, which silently shortens the video. Splitting a gap into
 * short, repeated frame entries keeps the real pacing in the encoded file.
 */
const MAX_SEGMENT_S = 0.1;

/**
 * ffmpeg concat-demuxer list. Paths are relative to the frame spool (the
 * encode's working directory), so no quoting or escaping is needed. The final
 * file is repeated to give the last frame a duration.
 */
export function concatList(frames: string[], durations: number[]): string {
  const lines = ["ffconcat version 1.0"];
  for (let index = 0; index < frames.length; index += 1) {
    let remaining = Math.max(MIN_FRAME_DURATION_S, durations[index] ?? MIN_FRAME_DURATION_S);
    while (remaining > 0) {
      const segment = Math.min(MAX_SEGMENT_S, remaining);
      lines.push(`file '${frames[index]}'`);
      lines.push(`duration ${segment.toFixed(4)}`);
      remaining -= segment;
      if (remaining < 0.001) break;
    }
  }
  if (frames.length > 0) lines.push(`file '${frames.at(-1)}'`);
  return `${lines.join("\n")}\n`;
}

interface ScreencastFrame {
  data?: unknown;
  sessionId?: unknown;
}

/**
 * Start a viewport recording against an existing CDP session. The caller owns
 * the session and must keep it open until the returned `done` resolves.
 */
export function record(cdp: Cdp, options: RecordingOptions): Recording {
  // ffmpeg runs with the frame spool as its cwd, so every path must be absolute.
  const outDir = resolve(options.outDir);
  const maxWidth = options.maxWidth ?? DEFAULT_MAX_WIDTH;
  const maxDurationMs = options.maxDurationMs ?? DEFAULT_MAX_DURATION_MS;
  const quality = options.quality ?? DEFAULT_QUALITY;
  const keepFrames = options.keepFrames ?? false;
  const framesDir = join(outDir, "frames");
  const videoPath = join(outDir, "video.mp4");
  const posterPath = join(outDir, "poster.jpg");
  const reportPath = join(outDir, "report.json");

  // A previous run's frames would otherwise be picked up by this one's list.
  rmSync(framesDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });

  const frames: string[] = [];
  const timestamps: number[] = [];
  const markers: PendingMarker[] = [];
  const startedWallMs = Date.now();
  let firstFrameWallMs: number | undefined;
  let lastFrameWallMs = startedWallMs;
  let stopReason: StopReason = "stopped";
  let stopping = false;

  const finish = Promise.withResolvers<WitnessReport>();
  let capTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setInterval> | undefined;

  /** Append a frame on one clock, so marker times and frame times agree. */
  const pushFrame = (name: string): void => {
    const now = Date.now() / 1_000;
    const previous = timestamps.at(-1);
    timestamps.push(previous !== undefined && now <= previous ? previous + 0.001 : now);
    frames.push(name);
    firstFrameWallMs ??= Date.now();
    lastFrameWallMs = Date.now();
  };

  const writeFrame = (data: string): void => {
    if (stopping) return;
    const name = `frame-${String(frames.length + 1).padStart(6, "0")}.jpg`;
    writeFileSync(join(framesDir, name), Buffer.from(data, "base64"));
    pushFrame(name);
  };

  const unsubscribe = cdp.on("Page.screencastFrame", (params) => {
    const frame = params as ScreencastFrame;
    // Screencast stalls without an ack per frame; failure to ack is not fatal
    // to the frames already written, so do not let it reject the recording.
    if (typeof frame.sessionId === "number" || typeof frame.sessionId === "string") {
      void cdp
        .send("Page.screencastFrameAck", { sessionId: frame.sessionId })
        .catch(() => undefined);
    }
    if (typeof frame.data === "string") writeFrame(frame.data);
  });

  let capturing = false;
  let captureInFlight: Promise<void> = Promise.resolve();
  // Serialize every screenshot, including forced marker checkpoints: two
  // concurrent captures can resolve out of order and invert the frame timeline.
  const captureNow = (force = false): Promise<void> => {
    if (stopping || (capturing && !force)) return captureInFlight;
    const job = captureInFlight.catch(() => undefined).then(async () => {
      if (stopping) return;
      capturing = true;
      try {
        const shot = await cdp.send<{ data: string }>("Page.captureScreenshot", {
          format: "jpeg",
          quality,
          fromSurface: false,
          captureBeyondViewport: false,
        });
        if (typeof shot.data === "string") writeFrame(shot.data);
      } catch {
        // A failed capture must not end the recording; the next tick retries.
      } finally {
        capturing = false;
      }
    });
    captureInFlight = job;
    return job;
  };

  // An occluded or idle window can stop producing compositor frames entirely.
  // Polling a screenshot keeps the timeline continuous; it only runs when the
  // screencast has gone quiet, so a visible window stays cheap.
  pollTimer = setInterval(() => {
    if (Date.now() - lastFrameWallMs >= 400) void captureNow();
  }, 150);

  const doStop = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    if (capTimer !== undefined) clearTimeout(capTimer);
    if (pollTimer !== undefined) clearInterval(pollTimer);
    unsubscribe();
    try {
      await cdp.send("Page.stopScreencast");
    } catch {
      // The socket may already be closing; the frames on disk are still valid.
    }

    try {
      if (frames.length === 0) {
        throw new Error(
          "Witness captured no frames. Was the window visible? " +
            "Bring the app to the front and check that CDP is attached to a page target.",
        );
      }
      const ffmpeg = findFfmpeg();
      if (!ffmpeg) throw new Error(ffmpegMissingMessage());

      const durations = frameDurations(timestamps);
      writeFileSync(join(framesDir, "frames.txt"), concatList(frames, durations));

      const encode = spawnSync(
        ffmpeg,
        [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          "frames.txt",
          "-vf",
          "pad=ceil(iw/2)*2:ceil(ih/2)*2",
          "-fps_mode",
          "vfr",
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "23",
          "-pix_fmt",
          "yuv420p",
          "-movflags",
          "+faststart",
          videoPath,
        ],
        { cwd: framesDir, encoding: "utf8" },
      );
      if (encode.error || encode.status !== 0) {
        throw new Error(
          `Witness encode failed: ${encode.stderr?.trim() || encode.error?.message || `ffmpeg exited ${encode.status}`}\n` +
            `Frames are kept at ${framesDir} for inspection.`,
        );
      }

      // The middle frame is the poster: the moment a reviewer wants before playing.
      copyFileSync(join(framesDir, frames[Math.floor(frames.length / 2)]!), posterPath);

      const stats = gapStats(timestamps);
      const durationMs = ((timestamps.at(-1) ?? 0) - (timestamps[0] ?? 0)) * 1_000;
      // One origin for every marker, chosen once when the report is built.
      const markerOrigin = firstFrameWallMs ?? startedWallMs;
      const report: WitnessReport = {
        video: videoPath,
        poster: posterPath,
        report: reportPath,
        durationMs: Math.max(0, Math.round(durationMs)),
        frameCount: frames.length,
        captureRate: stats.captureRate,
        largestGapMs: Math.round(stats.largestGapMs),
        bytes: statSync(videoPath).size,
        maxWidth,
        stopReason,
        frameTimestampsMs: timestamps.map((ts) =>
          Math.max(0, Math.round((ts - (timestamps[0] ?? ts)) * 1_000)),
        ),
        markers: markers.map((marker) => ({
          label: marker.label,
          atMs: Math.max(0, marker.wallMs - markerOrigin),
        })),
      };
      writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
      if (!keepFrames) rmSync(framesDir, { recursive: true, force: true });
      finish.resolve(report);
    } catch (error) {
      finish.reject(error instanceof Error ? error : new Error(String(error)));
    }
  };

  void (async () => {
    // Bringing the window forward first: rAF and the compositor throttle a
    // hidden window, which would record a misleading number of frames.
    await cdp.send("Page.bringToFront").catch(() => undefined);
    await cdp.send("Page.enable").catch(() => undefined);
    // Prime the compositor. On Electron a screencast started before the first
    // recomposition can emit one frame and then stall. A device-metrics change
    // forces a new compositor surface; clearing it restores the real viewport,
    // so recording never leaves the app resized.
    await cdp
      .send("Emulation.setDeviceMetricsOverride", {
        width: maxWidth,
        height: Math.round((maxWidth * 9) / 16),
        deviceScaleFactor: 1,
        mobile: false,
      })
      .catch(() => undefined);
    await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality,
      maxWidth,
      everyNthFrame: 1,
    });
  })().catch((error: unknown) => {
    if (!stopping) {
      stopping = true;
      if (capTimer !== undefined) clearTimeout(capTimer);
      if (pollTimer !== undefined) clearInterval(pollTimer);
      unsubscribe();
      finish.reject(error instanceof Error ? error : new Error(String(error)));
    }
  });

  // A marker's frame may still be in flight when stop() arrives. Flush it so
  // the encoded timeline always covers the moments the report names.
  const stopInternal = async (): Promise<void> => {
    try {
      await captureInFlight;
    } catch {
      // A failed checkpoint capture cannot invalidate the frames already kept.
    }
    await doStop();
  };

  // Cap by time, not by frame arrival: a static window produces no frames, and
  // waiting for one would leave the recording running forever.
  capTimer = setTimeout(() => {
    stopReason = "duration-cap";
    void stopInternal();
  }, maxDurationMs);

  return {
    mark(label: string): void {
      if (stopping) return;
      // A marker is also a capture checkpoint: without a frame at that moment
      // the video would not actually cover the moment the marker names.
      void captureNow(true);
      markers.push({ label, wallMs: Date.now() });
    },
    stop(): Promise<WitnessReport> {
      void stopInternal();
      return finish.promise;
    },
    done: finish.promise,
  };
}
