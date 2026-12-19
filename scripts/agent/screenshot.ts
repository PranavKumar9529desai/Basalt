/**
 * Screenshot capture for scenarios and `agent:screenshot`.
 *
 * The one place `Page.captureScreenshot` is called: tools run inside the
 * renderer and cannot capture their own frame, so a picture is script-side
 * protocol work that borrows the shared CDP client.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Cdp } from "./cdp";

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
}

export interface CaptureResult {
  path: string;
  bytes: number;
  /** The CSS-pixel box the picture covers. */
  clip: { x: number; y: number; width: number; height: number };
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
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

function pngSize(png: Buffer): { width: number; height: number } {
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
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

function cropFullFrame(
  png: Buffer,
  viewport: { width: number; height: number },
  clip: Box,
  scale: number,
  outPath: string,
): CaptureResult {
  const size = pngSize(png);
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
        `crop=${w}:${h}:${x}:${y},scale=${Math.max(1, Math.round(clip.width * scale))}:${Math.max(1, Math.round(clip.height * scale))}`,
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
  return { path: outPath, bytes: readFileSync(outPath).byteLength, clip };
}

async function captureClip(
  cdp: Cdp,
  clip: Box,
  outPath: string,
  scale: number,
  fullFrame = false,
): Promise<CaptureResult> {
  mkdirSync(dirname(outPath), { recursive: true });
  if (fullFrame) {
    const full = await captureFullFrame(cdp);
    return cropFullFrame(full.png, full.viewport, clip, scale, outPath);
  }
  // A window parked on another workspace gets no compositor frames: the
  // clipped capture times out, and a later one comes back as a full frame
  // ignoring the clip. Verify the frame size; when it does not match the
  // clip, capture the whole viewport and crop it locally.
  try {
    const png = await captureOnce(cdp, clip, scale);
    const size = pngSize(png);
    const expectedWidth = Math.round(clip.width * scale);
    const expectedHeight = Math.round(clip.height * scale);
    if (
      Math.abs(size.width - expectedWidth) <= 1 &&
      Math.abs(size.height - expectedHeight) <= 1
    ) {
      writeFileSync(outPath, png);
      return { path: outPath, bytes: png.byteLength, clip };
    }
  } catch (error) {
    if (!String(error).includes("CDP timeout")) throw error;
  }
  const full = await captureFullFrame(cdp);
  return cropFullFrame(full.png, full.viewport, clip, scale, outPath);
}

async function readViewport(cdp: Cdp): Promise<{ width: number; height: number }> {
  const sizeJson = await cdp.evaluate<string>(
    "JSON.stringify({ width: window.innerWidth, height: window.innerHeight })",
  );
  return JSON.parse(sizeJson) as { width: number; height: number };
}

/** Capture the element matching `selector` (plus margin) as a PNG. */
export async function captureElement(
  cdp: Cdp,
  selector: string,
  outPath: string,
  options: CaptureOptions = {},
): Promise<CaptureResult> {
  const margin = options.margin ?? 12;
  const scale = options.scale ?? 2;
  const timeoutMs = options.timeoutMs ?? 1_500;
  const deadline = Date.now() + timeoutMs;
  let box = await readBox(cdp, selector);
  while (box === null && Date.now() < deadline) {
    await delay(50);
    box = await readBox(cdp, selector);
  }
  if (box === null) throw new Error(`captureElement: nothing matches ${selector}`);

  const viewport = await readViewport(cdp);
  return captureClip(
    cdp,
    clampClip(box, viewport, margin),
    outPath,
    scale,
    options.fullFrame,
  );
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
  if (surface === "window") {
    return captureWindow(cdp, outPath, options.scale ?? 1);
  }
  const margin = options.margin ?? 12;
  const scale = options.scale ?? 2;
  const timeoutMs = options.timeoutMs ?? 1_500;
  const deadline = Date.now() + timeoutMs;
  const target = surface as Exclude<ScreenshotSurface, "window">;
  let box = await readSurfaceBox(cdp, target);
  while (box === null && Date.now() < deadline) {
    await delay(50);
    box = await readSurfaceBox(cdp, target);
  }
  if (box === null) {
    throw new Error(`captureSurface: surface "${surface}" is not mounted`);
  }
  const viewport = await readViewport(cdp);
  return captureClip(
    cdp,
    clampClip(box, viewport, margin),
    outPath,
    scale,
    options.fullFrame,
  );
}

/** Capture the whole app viewport (the graph smoke test uses this). */
export async function captureWindow(
  cdp: Cdp,
  outPath: string,
  scale = 1,
): Promise<CaptureResult> {
  const { width, height } = await readViewport(cdp);
  return captureClip(cdp, { x: 0, y: 0, width, height }, outPath, scale);
}
