import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Cdp } from "./cdp";
import {
  assertPixelLock,
  buildContactSheet,
  captureScreenshot,
  captureSurface,
  clampClip,
  decodePng,
  encodePng,
  parseClip,
  parseViewport,
  pixelLock,
  SCREENSHOT_SURFACES,
  settleFrame,
  stripHash,
  withDeviceMetrics,
} from "./screenshot";

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "basalt-shot-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

interface FakeCall {
  method: string;
  params?: Record<string, unknown>;
}

function solidPng(width: number, height: number, color: [number, number, number, number] = [10, 20, 30, 255]): Buffer {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba[i * 4] = color[0];
    rgba[i * 4 + 1] = color[1];
    rgba[i * 4 + 2] = color[2];
    rgba[i * 4 + 3] = color[3];
  }
  return encodePng(width, height, rgba);
}

function fakeCdp(options: {
  width?: number;
  height?: number;
  onCapture?: (call: FakeCall) => Buffer;
  failEval?: boolean;
} = {}): { cdp: Cdp; calls: FakeCall[]; evaluations: string[] } {
  let width = options.width ?? 640;
  let height = options.height ?? 480;
  let dpr = 1;
  let overrideDpr = 1;
  const calls: FakeCall[] = [];
  const evaluations: string[] = [];
  const listeners = new Map<string, Set<(params: Record<string, unknown>) => void>>();
  const cdp = {
    port: 1,
    target: { id: "t", type: "page", url: "http://test", webSocketDebuggerUrl: "ws://test" },
    ws: {} as WebSocket,
    async send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      calls.push({ method, params });
      if (method === "Emulation.setDeviceMetricsOverride") {
        width = Number(params.width ?? width);
        height = Number(params.height ?? height);
        dpr = Number(params.deviceScaleFactor ?? 1);
        overrideDpr = dpr;
        return {} as T;
      }
      if (method === "Emulation.clearDeviceMetricsOverride") {
        dpr = 1;
        overrideDpr = 1;
        return {} as T;
      }
      if (method === "Page.captureScreenshot") {
        if (options.onCapture) return { data: options.onCapture({ method, params }).toString("base64") } as T;
        const clip = (params.clip ?? {}) as { width: number; height: number; scale?: number };
        const outW = Math.max(1, Math.round(clip.width * (clip.scale ?? 1) * overrideDpr));
        const outH = Math.max(1, Math.round(clip.height * (clip.scale ?? 1) * overrideDpr));
        return { data: solidPng(outW, outH).toString("base64") } as T;
      }
      return {} as T;
    },
    async evaluate<T = unknown>(expression: string): Promise<T> {
      evaluations.push(expression);
      if (options.failEval && expression.includes("document.getAnimations")) {
        throw new Error("settle failed");
      }
      if (expression.includes("window.innerWidth")) {
        return JSON.stringify({ width, height, dpr }) as T;
      }
      if (expression.includes("document.querySelector")) {
        return JSON.stringify({ x: 10, y: 20, width: 100, height: 50 }) as T;
      }
      return true as T;
    },
    on(method: string, handler: (params: Record<string, unknown>) => void) {
      const set = listeners.get(method) ?? new Set();
      set.add(handler);
      listeners.set(method, set);
      return () => set.delete(handler);
    },
    consoleTail: () => [],
    clearConsole: () => undefined,
    close: () => undefined,
  } as Cdp;
  return { cdp, calls, evaluations };
}

describe("agent screenshot helpers", () => {
  it("exposes expected named surfaces", () => {
    expect(SCREENSHOT_SURFACES).toContain("window");
    expect(SCREENSHOT_SURFACES).toContain("quick-switcher");
    expect(SCREENSHOT_SURFACES).toContain("command-palette");
    expect(SCREENSHOT_SURFACES).toContain("editor");
  });

  it("clamps expanded clip rectangles inside viewport bounds", () => {
    const clip = clampClip(
      { x: 4, y: 6, width: 800, height: 600 },
      { width: 800, height: 600 },
      12,
    );
    expect(clip).toEqual({ x: 0, y: 0, width: 800, height: 600 });
  });

  it("expands clip by margin when inside viewport", () => {
    const clip = clampClip(
      { x: 100, y: 120, width: 300, height: 200 },
      { width: 1280, height: 800 },
      10,
    );
    expect(clip).toEqual({ x: 90, y: 110, width: 320, height: 220 });
  });

  it("rejects unknown surface names before touching CDP", async () => {
    const fakeCdp = {} as Cdp;
    await expect(
      captureSurface(fakeCdp, "nonexistent-surface", "/tmp/unused.png"),
    ).rejects.toThrow(/unknown surface "nonexistent-surface"/);
  });

  it("parses clip and viewport flags and rejects malformed values", () => {
    expect(parseClip("1, 2, 300, 400")).toEqual({ x: 1, y: 2, width: 300, height: 400 });
    expect(parseViewport("1280 x 800")).toEqual({ width: 1280, height: 800 });
    expect(() => parseClip("1,2,0,4")).toThrow(/width and height must be positive/);
    expect(() => parseClip("not-a-clip")).toThrow(/expected x,y,w,h/);
    expect(() => parseViewport("wide")).toThrow(/expected WxH/);
    expect(() => parseViewport("0x10")).toThrow(/positive/);
  });

  it("returns dimensions, hash, clip and strips from a capture", async () => {
    const { cdp, calls } = fakeCdp();
    const out = path.join(tempDir(), "clip.png");
    const result = await captureScreenshot(cdp, out, {
      clip: { x: 4, y: 6, width: 40, height: 20 },
      viewport: { width: 800, height: 600 },
      dpr: 2,
      scale: 1,
      strips: 2,
    });
    expect(result.path).toBe(out);
    expect(result.width).toBe(80);
    expect(result.height).toBe(40);
    expect(result.clip).toEqual({ x: 4, y: 6, width: 40, height: 20 });
    expect(result.bytes).toBe(fs.readFileSync(out).byteLength);
    expect(result.sha256).toBe(
      createHash("sha256").update(fs.readFileSync(out)).digest("hex"),
    );
    expect(result.strips).toHaveLength(2);
    const override = calls.find((c) => c.method === "Emulation.setDeviceMetricsOverride");
    expect(override?.params).toMatchObject({
      width: 800,
      height: 600,
      deviceScaleFactor: 2,
    });
    expect(calls.some((c) => c.method === "Emulation.clearDeviceMetricsOverride")).toBe(true);
  });

  it("runs the clean-frame settle routine and restores device metrics in finally", async () => {
    const { cdp, calls, evaluations } = fakeCdp();
    const out = path.join(tempDir(), "settled.png");
    await captureScreenshot(cdp, out, {
      clip: { x: 0, y: 0, width: 100, height: 50 },
      dpr: 2,
      settle: true,
      scale: 1,
    });
    expect(calls.some((c) => c.method === "Input.dispatchMouseEvent" && c.params?.x === 8 && c.params?.y === 8)).toBe(true);
    const settle = evaluations.find((expression) => expression.includes("document.getAnimations"));
    expect(settle).toContain("blur()");
    expect(settle).toContain("removeAllRanges()");
    expect(settle).toContain("document.fonts.ready");
    expect(calls.filter((c) => c.method === "Emulation.clearDeviceMetricsOverride")).toHaveLength(1);
  });

  it("clears device metrics even when capture or settle fails", async () => {
    const { cdp, calls } = fakeCdp({ failEval: true });
    await expect(
      captureScreenshot(cdp, path.join(tempDir(), "fail.png"), {
        clip: { x: 0, y: 0, width: 100, height: 50 },
        dpr: 2,
        settle: true,
      }),
    ).rejects.toThrow("settle failed");
    expect(calls.some((c) => c.method === "Emulation.setDeviceMetricsOverride")).toBe(true);
    expect(calls.some((c) => c.method === "Emulation.clearDeviceMetricsOverride")).toBe(true);

    let ran = false;
    await expect(
      withDeviceMetrics(cdp, { viewport: { width: 500, height: 400 } }, async () => {
        ran = true;
        throw new Error("run failed");
      }),
    ).rejects.toThrow("run failed");
    expect(ran).toBe(true);
    expect(
      calls.filter((c) => c.method === "Emulation.clearDeviceMetricsOverride").length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("resolves selector boxes and applies margin clipping", async () => {
    const { cdp, calls } = fakeCdp();
    const out = path.join(tempDir(), "selector.png");
    const result = await captureScreenshot(cdp, out, {
      selector: "[role=menu]",
      scale: 1,
      margin: 5,
    });
    expect(result.clip).toEqual({ x: 5, y: 15, width: 110, height: 60 });
    const shot = calls.find((c) => c.method === "Page.captureScreenshot");
    expect(shot?.params?.clip).toMatchObject({ x: 5, y: 15, width: 110, height: 60, scale: 1 });
  });

  it("hashes decoded pixels into strips and detects a changed strip with pixelLock", () => {
    const dir = tempDir();
    const aPath = path.join(dir, "a.png");
    const bPath = path.join(dir, "b.png");
    const base = new Uint8Array(4 * 4 * 4);
    for (let i = 0; i < 4 * 4; i += 1) {
      base[i * 4] = 100;
      base[i * 4 + 1] = 100;
      base[i * 4 + 2] = 100;
      base[i * 4 + 3] = 255;
    }
    fs.writeFileSync(aPath, encodePng(4, 4, base));
    const changed = new Uint8Array(base);
    changed[0] = 255;
    changed[1] = 0;
    fs.writeFileSync(bPath, encodePng(4, 4, changed));

    const lock = stripHash(aPath, { strips: 2 });
    expect(lock.width).toBe(4);
    expect(lock.height).toBe(4);
    expect(lock.strips).toHaveLength(2);
    expect(stripHash(aPath, { strips: 2 }).sha256).toBe(lock.sha256);
    expect(pixelLock(aPath, lock, { strips: 2 }).ok).toBe(true);
    const mismatch = pixelLock(bPath, lock, { strips: 2 });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.mismatchStrips).toEqual([0]);
    expect(() => assertPixelLock(bPath, lock, { strips: 2, label: "sample" })).toThrow(
      /sample mismatch/,
    );
  });

  it("round-trips PNG pixels and builds a contact sheet", () => {
    const png = solidPng(3, 2, [1, 2, 3, 255]);
    const decoded = decodePng(png);
    expect(decoded.width).toBe(3);
    expect(decoded.height).toBe(2);
    expect(Array.from(decoded.rgba.slice(0, 4))).toEqual([1, 2, 3, 255]);
    const sheet = buildContactSheet(
      [decoded, decodePng(solidPng(2, 3, [9, 9, 9, 255]))],
      { columns: 2, cellWidth: 10, gap: 2 },
    );
    expect(sheet.width).toBeGreaterThan(10);
    expect(sheet.height).toBeGreaterThan(10);
    expect(decodePng(encodePng(sheet.width, sheet.height, sheet.rgba)).width).toBe(sheet.width);
  });

  it("settleFrame parks the pointer and awaits fonts/animations", async () => {
    const { cdp, calls, evaluations } = fakeCdp();
    await settleFrame(cdp);
    expect(calls.find((c) => c.method === "Input.dispatchMouseEvent")?.params).toMatchObject({
      type: "mouseMoved",
      x: 8,
      y: 8,
    });
    expect(evaluations.some((expression) => expression.includes("document.fonts.ready"))).toBe(true);
  });
});
