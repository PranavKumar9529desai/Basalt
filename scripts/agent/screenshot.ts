/**
 * Screenshot capture for scenarios and `agent:screenshot`.
 *
 * The one place `Page.captureScreenshot` is called: tools run inside the
 * renderer and cannot capture their own frame, so a picture is script-side
 * protocol work that borrows the shared CDP client.
 */
import { mkdirSync, writeFileSync } from "node:fs";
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

async function captureClip(
  cdp: Cdp,
  clip: Box,
  outPath: string,
  scale: number,
): Promise<CaptureResult> {
  mkdirSync(dirname(outPath), { recursive: true });
  const shot = await cdp.send<{ data: string }>("Page.captureScreenshot", {
    format: "png",
    clip: { ...clip, scale },
    captureBeyondViewport: false,
    fromSurface: false,
  });
  const bytes = Buffer.from(shot.data, "base64");
  writeFileSync(outPath, bytes);
  return { path: outPath, bytes: bytes.byteLength, clip };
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
  return captureClip(cdp, clampClip(box, viewport, margin), outPath, scale);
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
  return captureClip(cdp, clampClip(box, viewport, margin), outPath, scale);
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
