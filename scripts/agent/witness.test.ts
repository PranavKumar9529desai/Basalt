import { describe, expect, it } from "vitest";
import {
  capStopMessage,
  concatList,
  ffmpegMissingMessage,
  findFfmpeg,
  findFfprobe,
  frameDurations,
  frameGaps,
  gapStats,
} from "./witness";

describe("frameGaps", () => {
  it("returns one raw gap per consecutive pair", () => {
    const gaps = frameGaps([1, 1.05, 1.25]);
    expect(gaps).toHaveLength(2);
    expect(gaps[0]).toBeCloseTo(0.05);
    expect(gaps[1]).toBeCloseTo(0.2);
  });

  it("has no entries for zero or one frame", () => {
    expect(frameGaps([])).toEqual([]);
    expect(frameGaps([1])).toEqual([]);
  });
});

describe("frameDurations", () => {
  it("shows each frame until the next one arrives", () => {
    expect(frameDurations([])).toEqual([]);
    expect(frameDurations([1])).toEqual([1 / 30]);
    const durations = frameDurations([1, 1.1, 1.25]);
    expect(durations).toHaveLength(3);
    expect(durations[0]).toBeCloseTo(0.1);
    expect(durations[1]).toBeCloseTo(0.15);
    expect(durations[2]).toBeCloseTo(1 / 30);
  });

  it("clamps non-finite and non-positive gaps instead of emitting zero", () => {
    const durations = frameDurations([1, Number.NaN, 1]);
    expect(durations).toEqual([1 / 30, 1 / 30, 1 / 30]);
  });
});

describe("gapStats", () => {
  it("reports the largest raw gap and captures per second over the span", () => {
    const stats = gapStats([1, 1.05, 1.25]);
    expect(stats.largestGapMs).toBeCloseTo(200);
    expect(stats.captureRate).toBeCloseTo(8);
  });

  it("does not report a rate for a single frame", () => {
    expect(gapStats([1])).toEqual({ largestGapMs: 0, captureRate: 0 });
  });
});

describe("failure messages", () => {
  it("cap message names the bound and the fix", () => {
    expect(capStopMessage(5)).toBe(
      "Recording stopped at the 5s cap. Raise --seconds to capture a longer run.",
    );
  });

  it("missing-ffmpeg message carries an install path and the override", () => {
    const message = ffmpegMissingMessage();
    expect(message).toContain("ffmpeg");
    expect(message).toContain("install");
    expect(message).toContain("BASALT_FFMPEG");
  });

  it("honours an explicit ffmpeg override", () => {
    const original = process.env.BASALT_FFMPEG;
    try {
      process.env.BASALT_FFMPEG = "/definitely/not/ffmpeg";
      expect(findFfmpeg()).toBeNull();
    } finally {
      if (original === undefined) delete process.env.BASALT_FFMPEG;
      else process.env.BASALT_FFMPEG = original;
    }
  });

  it("derives ffprobe from the ffmpeg override", () => {
    const ffmpeg = process.env.BASALT_FFMPEG;
    const probe = process.env.BASALT_FFPROBE;
    try {
      delete process.env.BASALT_FFPROBE;
      process.env.BASALT_FFMPEG = "/opt/tools/bin/ffmpeg";
      expect(findFfprobe()).toBe("/opt/tools/bin/ffprobe");
    } finally {
      if (ffmpeg === undefined) delete process.env.BASALT_FFMPEG;
      else process.env.BASALT_FFMPEG = ffmpeg;
      if (probe === undefined) delete process.env.BASALT_FFPROBE;
      else process.env.BASALT_FFPROBE = probe;
    }
  });
});

describe("concatList", () => {
  it("lists every frame with a duration and repeats the last to close it", () => {
    expect(concatList(["a.jpg", "b.jpg"], [0.05, 0.1])).toBe(
      [
        "ffconcat version 1.0",
        "file 'a.jpg'",
        "duration 0.0500",
        "file 'b.jpg'",
        "duration 0.1000",
        "file 'b.jpg'",
        "",
      ].join("\n"),
    );
  });

  it("splits a long gap into short segments so ffmpeg keeps the pacing", () => {
    const list = concatList(["a.jpg"], [0.75]);
    const durations = [...list.matchAll(/duration ([\d.]+)/g)].map((match) => Number(match[1]));
    expect(durations.every((value) => value <= 0.1)).toBe(true);
    expect(durations.reduce((sum, value) => sum + value, 0)).toBeCloseTo(0.75, 2);
  });
});
