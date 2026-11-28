/**
 * Screenshot capture for scenarios.
 *
 * The one place `Page.captureScreenshot` is called: tools run inside the
 * renderer and cannot capture their own frame, so a picture is script-side
 * protocol work that borrows the shared CDP client.
 */
import { writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import type { Cdp } from "./cdp";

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

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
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

  const clip = {
    x: Math.max(0, box.x - margin),
    y: Math.max(0, box.y - margin),
    width: box.width + margin * 2,
    height: box.height + margin * 2,
  };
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

/** Capture the whole app viewport (the graph smoke test uses this). */
export async function captureWindow(
  cdp: Cdp,
  outPath: string,
  scale = 1,
): Promise<CaptureResult> {
  const sizeJson = await cdp.evaluate<string>(
    "JSON.stringify({ w: window.innerWidth, h: window.innerHeight })",
  );
  const { w, h } = JSON.parse(sizeJson) as { w: number; h: number };
  const clip = { x: 0, y: 0, width: w, height: h };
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
