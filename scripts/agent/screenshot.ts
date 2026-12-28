/**
 * Screenshot capture for scenarios and `agent:screenshot`.
 *
 * The one place `Page.captureScreenshot` is called: tools run inside the
 * renderer and cannot capture their own frame, so a picture is script-side
 * protocol work that borrows the shared CDP client.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Cdp } from "./cdp";
import { pngDimensions, stripHash } from "./png";

export {
  assertPixelLock,
  buildContactSheet,
  createPixelLock,
  decodePng,
  encodePng,
  pixelLock,
  scaleImageToWidth,
  stripHash,
  type PixelLock,
  type PixelLockComparison,
  type StripHashOptions,
  type StripHashResult,
} from "./png";

export const SCREENSHOT_SURFACES = [
  "window",
  "quick-switcher",
  "command-palette",
  "search",
  "settings",
  "context-menu",
  "editor",
  "sidebar-left",
  "sidebar-right",
  "tab-bar",
  "workspace",
] as const;

export type ScreenshotSurface = (typeof SCREENSHOT_SURFACES)[number];

export interface CaptureOptions {
  /** CSS-pixel margin around the element box. */
  margin?: number;
  /** Device pixel ratio for the capture; 2 keeps 16 px icons readable. */
  scale?: number;
  /** How long to wait for the element to mount. */
  timeoutMs?: number;
  /** Skip the clipped compositor path and crop a full-viewport frame locally. */
  fullFrame?: boolean;
  /** Explicit CSS-pixel rectangle, bypassing element/surface resolution. */
  clip?: Box;
  /** Emulated CSS viewport size, sent with Emulation.setDeviceMetricsOverride. */
  viewport?: { width: number; height: number };
  /** Device pixel ratio override, restored with clearDeviceMetricsOverride in finally. */
  dpr?: number;
  /** Named surface to capture; defaults to `"window"`. */
  surface?: string;
  /** CSS selector to capture (mutually exclusive with a named non-window surface). */
  selector?: string;
  /** Run the clean-frame routine before capture. */
  settle?: boolean;
  /** Number of pixel-lock strips to include in the result, when requested. */
  strips?: number;
}

export interface CaptureResult {
  path: string;
  bytes: number;
  /** Actual PNG pixel width. */
  width: number;
  /** Actual PNG pixel height. */
  height: number;
  /** The CSS-pixel box the picture covers. */
  clip: { x: number; y: number; width: number; height: number };
  /** SHA-256 of the PNG file bytes. */
  sha256: string;
  /** Per-strip pixel hashes (present when `strips` was requested). */
  strips?: string[];
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Parse `x,y,w,h` into a clip rectangle. */
export function parseClip(value: string): Box {
  const parts = value.split(",").map((part) => Number(part.trim()));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) {
    throw new Error(`invalid --clip "${value}"; expected x,y,w,h`);
  }
  const [x, y, width, height] = parts as [number, number, number, number];
  if (width <= 0 || height <= 0) {
    throw new Error(`invalid --clip "${value}"; width and height must be positive`);
  }
  return { x, y, width, height };
}

/** Parse `WxH` into a viewport size. */
export function parseViewport(value: string): { width: number; height: number } {
  const match = /^\s*(\d+)\s*[xX]\s*(\d+)\s*$/.exec(value);
  if (!match) throw new Error(`invalid --viewport "${value}"; expected WxH`);
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`invalid --viewport "${value}"; width and height must be positive`);
  }
  return { width, height };
}

/** Expand `box` by `margin` and clamp within `[0, viewport]`. */
export function clampClip(
  box: Box,
  viewport: { width: number; height: number },
  margin: number,
): Box {
  const safeMargin = Math.max(0, margin);
  const left = Math.max(0, box.x - safeMargin);
  const top = Math.max(0, box.y - safeMargin);
  const right = Math.min(viewport.width, box.x + box.width + safeMargin);
  const bottom = Math.min(viewport.height, box.y + box.height + safeMargin);
  return {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
}

function surfaceExpression(surface: Exclude<ScreenshotSurface, "window">): string {
  switch (surface) {
    case "quick-switcher":
      return `document.querySelector('input[aria-controls="quick-switcher-results"]')?.closest('[role="dialog"]')`;
    case "command-palette":
      return `document.querySelector('input[aria-controls="command-palette-results"]')?.closest('[role="dialog"]')`;
    case "search":
      return `document.querySelector('[role="dialog"] input[aria-controls="search-result-list"]')?.closest('[role="dialog"]')`;
    case "settings":
      return `document.querySelector('input[placeholder="Search settings..."]')?.closest('[role="dialog"]')`;
    case "context-menu":
      return `document.querySelector('[role="menu"]')`;
    case "editor":
      return `(document.querySelector('.workspace-leaf.mod-active .cm-editor') ?? document.querySelector('.cm-editor'))`;
    case "sidebar-left":
      return `document.querySelector('[data-dock-panel="left"]')`;
    case "sidebar-right":
      return `document.querySelector('[data-dock-panel="right"]')`;
    case "tab-bar":
      return `document.querySelector('[role="tablist"]')`;
    case "workspace":
      return `document.querySelector('[data-basalt-workspace-frame]')`;
  }
}

async function readBox(cdp: Cdp, selector: string): Promise<Box | null> {
  const json = await cdp.evaluate<string | null>(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return JSON.stringify({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
  })()`);
  return json === null ? null : (JSON.parse(json) as Box);
}

async function readSurfaceBox(
  cdp: Cdp,
  surface: Exclude<ScreenshotSurface, "window">,
): Promise<Box | null> {
  const json = await cdp.evaluate<string | null>(`(() => {
    const el = ${surfaceExpression(surface)};
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return JSON.stringify({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
  })()`);
  return json === null ? null : (JSON.parse(json) as Box);
}

async function captureOnce(cdp: Cdp, clip: Box, scale: number): Promise<Buffer> {
  const shot = await cdp.send<{ data: string }>(
    "Page.captureScreenshot",
    {
      format: "png",
      clip: { ...clip, scale },
      captureBeyondViewport: false,
      fromSurface: false,
    },
    8_000,
  );
  return Buffer.from(shot.data, "base64");
}

async function captureFullFrame(
  cdp: Cdp,
): Promise<{ png: Buffer; viewport: { width: number; height: number } }> {
  const viewport = await readViewport(cdp);
  const clip = { x: 0, y: 0, width: viewport.width, height: viewport.height };
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return { png: await captureOnce(cdp, clip, 1), viewport };
    } catch (error) {
      if (!String(error).includes("CDP timeout")) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

function finalizeResult(
  outPath: string,
  clip: Box,
  stripsRequested?: number,
): CaptureResult {
  const png = readFileSync(outPath);
  const dims = pngDimensions(png);
  const result: CaptureResult = {
    path: outPath,
    bytes: png.byteLength,
    width: dims.width,
    height: dims.height,
    clip,
    sha256: createHash("sha256").update(png).digest("hex"),
  };
  if (stripsRequested !== undefined) {
    result.strips = stripHash(png, { strips: stripsRequested }).strips;
  }
  return result;
}

function cropFullFrame(
  png: Buffer,
  viewport: { width: number; height: number },
  clip: Box,
  scale: number,
  outPath: string,
  pixelRatio = 1,
  stripsRequested?: number,
): CaptureResult {
  const size = pngDimensions(png);
  const effScale = size.width / viewport.width;
  const x = Math.max(0, Math.round(clip.x * effScale));
  const y = Math.max(0, Math.round(clip.y * effScale));
  const w = Math.max(1, Math.min(Math.round(clip.width * effScale), size.width - x));
  const h = Math.max(1, Math.min(Math.round(clip.height * effScale), size.height - y));
  const tmpPath = outPath + ".full.png";
  writeFileSync(tmpPath, png);
  try {
    const result = spawnSync(
      "ffmpeg",
      [
        "-y",
        "-i",
        tmpPath,
        "-vf",
        `crop=${w}:${h}:${x}:${y},scale=${Math.max(1, Math.round(clip.width * scale * pixelRatio))}:${Math.max(1, Math.round(clip.height * scale * pixelRatio))}`,
        outPath,
      ],
      { stdio: "ignore" },
    );
    if (result.status !== 0) {
      throw new Error(`screenshot crop failed: ffmpeg exited ${result.status}`);
    }
  } finally {
    rmSync(tmpPath, { force: true });
  }
  return finalizeResult(outPath, clip, stripsRequested);
}

async function captureClip(
  cdp: Cdp,
  clip: Box,
  outPath: string,
  scale: number,
  fullFrame = false,
  pixelRatio = 1,
  stripsRequested?: number,
): Promise<CaptureResult> {
  mkdirSync(dirname(outPath), { recursive: true });
  if (fullFrame) {
    const full = await captureFullFrame(cdp);
    return cropFullFrame(
      full.png,
      full.viewport,
      clip,
      scale,
      outPath,
      pixelRatio,
      stripsRequested,
    );
  }
  // A window parked on another workspace gets no compositor frames: the
  // clipped capture times out, and a later one comes back as a full frame
  // ignoring the clip. Verify the frame size; when it does not match the
  // clip, capture the whole viewport and crop it locally.
  try {
    const png = await captureOnce(cdp, clip, scale);
    const size = pngDimensions(png);
    const expectedWidth = Math.round(clip.width * scale * pixelRatio);
    const expectedHeight = Math.round(clip.height * scale * pixelRatio);
    if (
      Math.abs(size.width - expectedWidth) <= 1 &&
      Math.abs(size.height - expectedHeight) <= 1
    ) {
      writeFileSync(outPath, png);
      return finalizeResult(outPath, clip, stripsRequested);
    }
  } catch (error) {
    if (!String(error).includes("CDP timeout")) throw error;
  }
  const full = await captureFullFrame(cdp);
  return cropFullFrame(
    full.png,
    full.viewport,
    clip,
    scale,
    outPath,
    pixelRatio,
    stripsRequested,
  );
}

async function readViewport(cdp: Cdp): Promise<{ width: number; height: number }> {
  const sizeJson = await cdp.evaluate<string>(
    "JSON.stringify({ width: window.innerWidth, height: window.innerHeight })",
  );
  return JSON.parse(sizeJson) as { width: number; height: number };
}

async function readViewportState(
  cdp: Cdp,
): Promise<{ width: number; height: number; dpr: number }> {
  const sizeJson = await cdp.evaluate<string>(
    "JSON.stringify({ width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 })",
  );
  const parsed = JSON.parse(sizeJson) as { width: number; height: number; dpr: number };
  return {
    width: parsed.width,
    height: parsed.height,
    dpr: Number.isFinite(parsed.dpr) && parsed.dpr > 0 ? parsed.dpr : 1,
  };
}

/**
 * Apply viewport/DPR device metrics around `run`, always clearing the override
 * in `finally` so a failed capture never leaves the app at the audit size.
 */
export async function withDeviceMetrics<T>(
  cdp: Cdp,
  options: Pick<CaptureOptions, "viewport" | "dpr">,
  run: (effectiveDpr: number) => Promise<T>,
): Promise<T> {
  if (!options.viewport && options.dpr === undefined) {
    return run(options.dpr ?? 1);
  }
  if (options.dpr !== undefined && (!Number.isFinite(options.dpr) || options.dpr <= 0)) {
    throw new Error("screenshot --dpr must be a positive number");
  }
  const current = await readViewportState(cdp);
  const width = options.viewport?.width ?? current.width;
  const height = options.viewport?.height ?? current.height;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("screenshot viewport width/height must be positive numbers");
  }
  const dpr = options.dpr ?? current.dpr;
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: dpr,
    mobile: false,
    screenWidth: width,
    screenHeight: height,
  });
  try {
    return await run(options.dpr ?? 1);
  } finally {
    await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
  }
}

const SETTLE_EXPRESSION = `(async () => {
  const active = document.activeElement;
  if (active && typeof active.blur === "function") active.blur();
  const selection = typeof window.getSelection === "function" ? window.getSelection() : null;
  if (selection && typeof selection.removeAllRanges === "function") selection.removeAllRanges();
  const animations = typeof document.getAnimations === "function" ? document.getAnimations() : [];
  for (const animation of animations) {
    try {
      if (animation.playState === "running" || animation.playState === "pending") {
        animation.finish();
      }
    } catch {
      try { animation.cancel(); } catch {}
    }
  }
  if (document.fonts && document.fonts.ready) {
    try { await document.fonts.ready; } catch {}
  }
  if (document.hidden !== true) {
    await new Promise((resolve) => {
      let settled = false;
      const done = () => { if (!settled) { settled = true; clearTimeout(timer); resolve(true); } };
      const timer = setTimeout(done, 400);
      requestAnimationFrame(() => requestAnimationFrame(done));
    });
  }
  return true;
})()`;

/** Clean-frame routine: blur, clear selection, park pointer at (8,8), finish animations, await fonts. */
export async function settleFrame(cdp: Cdp): Promise<void> {
  await cdp
    .send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 8, y: 8, button: "none" })
    .catch(() => undefined);
  await cdp.evaluate(SETTLE_EXPRESSION, { awaitPromise: true, timeoutMs: 4_000 });
}

async function waitForBox(
  cdp: Cdp,
  read: () => Promise<Box | null>,
  label: string,
  timeoutMs: number,
): Promise<Box> {
  const deadline = Date.now() + timeoutMs;
  let box = await read();
  while (box === null && Date.now() < deadline) {
    await delay(50);
    box = await read();
  }
  if (box === null) throw new Error(label);
  return box;
}

/**
 * Capture a screenshot through the one shared pipeline. Supports explicit
 * clips, selectors, named surfaces, viewport/DPR overrides and clean-frame settle.
 */
export async function captureScreenshot(
  cdp: Cdp,
  outPath: string,
  options: CaptureOptions = {},
): Promise<CaptureResult> {
  if (options.clip && options.selector) {
    throw new Error("captureScreenshot: --clip and --selector are mutually exclusive");
  }
  if (options.selector && options.surface && options.surface !== "window") {
    throw new Error("captureScreenshot: --selector and --surface are mutually exclusive");
  }
  const scale = options.scale ?? (options.surface && options.surface !== "window" ? 2 : 1);
  const margin = options.margin ?? 12;
  const timeoutMs = options.timeoutMs ?? 1_500;
  const strips = options.strips;
  if (options.surface !== undefined && !(SCREENSHOT_SURFACES as readonly string[]).includes(options.surface)) {
    throw new Error(
      `captureScreenshot: unknown surface "${options.surface}"; valid: ${SCREENSHOT_SURFACES.join(", ")}`,
    );
  }

  return withDeviceMetrics(cdp, options, async (effectiveDpr) => {
    if (options.settle) await settleFrame(cdp);
    const viewport = await readViewport(cdp);
    let clip: Box;
    if (options.clip) {
      clip = clampClip(options.clip, viewport, 0);
    } else if (options.selector) {
      const box = await waitForBox(
        cdp,
        () => readBox(cdp, options.selector!),
        `captureElement: nothing matches ${options.selector}`,
        timeoutMs,
      );
      clip = clampClip(box, viewport, margin);
    } else {
      const surface = options.surface ?? "window";
      if (surface === "window") {
        clip = { x: 0, y: 0, width: viewport.width, height: viewport.height };
      } else {
        const target = surface as Exclude<ScreenshotSurface, "window">;
        const box = await waitForBox(
          cdp,
          () => readSurfaceBox(cdp, target),
          `captureSurface: surface "${surface}" is not mounted`,
          timeoutMs,
        );
        clip = clampClip(box, viewport, margin);
      }
    }
    return captureClip(cdp, clip, outPath, scale, options.fullFrame, effectiveDpr, strips);
  });
}

/** Capture the element matching `selector` (plus margin) as a PNG. */
export async function captureElement(
  cdp: Cdp,
  selector: string,
  outPath: string,
  options: CaptureOptions = {},
): Promise<CaptureResult> {
  return captureScreenshot(cdp, outPath, { ...options, selector, scale: options.scale ?? 2 });
}

/** Capture a named UI surface (or `"window"`) as a PNG. */
export async function captureSurface(
  cdp: Cdp,
  surface: string,
  outPath: string,
  options: CaptureOptions = {},
): Promise<CaptureResult> {
  if (!(SCREENSHOT_SURFACES as readonly string[]).includes(surface)) {
    throw new Error(
      `captureSurface: unknown surface "${surface}"; valid: ${SCREENSHOT_SURFACES.join(", ")}`,
    );
  }
  return captureScreenshot(cdp, outPath, {
    ...options,
    surface,
    scale: options.scale ?? (surface === "window" ? 1 : 2),
  });
}

/** Capture the whole app viewport (the graph smoke test uses this). */
export async function captureWindow(
  cdp: Cdp,
  outPath: string,
  scale = 1,
  options: CaptureOptions = {},
): Promise<CaptureResult> {
  return captureScreenshot(cdp, outPath, {
    ...options,
    surface: "window",
    scale,
  });
}
