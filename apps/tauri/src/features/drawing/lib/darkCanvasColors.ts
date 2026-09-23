/**
 * Dark-mode canvas colors without the fullscreen CSS filter.
 *
 * Upstream 0.18.1 renders dark mode by painting light colors and inverting
 * the WHOLE canvas bitmap per repaint
 * (`.excalidraw.theme--dark canvas { filter: invert(93%) hue-rotate(180deg) }`).
 * On software compositing that filter costs tens of ms per frame during every
 * stroke/drag/select — the measured 60–100ms paint rows (see README §dark
 * mode). We disable it (drawing-chrome.css `filter: none`) and map element
 * colors to the SAME values at `strokeStyle`/`fillStyle` set time instead:
 * same color math, ~100ns per set, no per-frame bitmap pass.
 *
 * Why this is safe:
 * - Output is pixel-identical (same invert+rotate math as the CSS filter).
 * - Stored scene data is untouched (mapping is render-time only), so files
 *   stay Obsidian-compatible.
 * - Theme reads are live per set, so toggling light/dark needs no cache bust.
 * - Detached canvases (SVG/PNG export) have no `.excalidraw` ancestor, so
 *   exports behave exactly as before.
 * - Non-string styles (gradients/patterns) and unparseable values pass
 *   through untouched.
 *
 * Upstream: excalidraw#2346, #9166, #4616 (filter lag reports),
 * obsidian-excalidraw#2520 (filter cost in complex CSS hosts),
 * excalidraw#10578 (upstream's own move off CSS filters — master only,
 * NOT in the 0.18.1 stable we pin).
 * REMOVE this module (+ its test + the `filter: none` rule) when we upgrade
 * past filter-based dark mode.
 */

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Result of parsing a CSS color, or null when the value must pass through. */
interface ParsedColor extends Rgb {
  alpha: number;
  family: "hex" | "rgb";
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * CSS `invert(93%)`: out = 0.93 * (255 - v) + v.
 * Then CSS `hue-rotate(180deg)` (cos = -1, sin = 0) applied left-to-right.
 * Grayscale is preserved by the rotation, so black maps to light gray and
 * white stays white — matching the filtered appearance exactly.
 */
export function applyDarkFilter(r: number, g: number, b: number): Rgb {
  const inv = (v: number) => 0.93 * (255 - v) + v;
  const ir = inv(r);
  const ig = inv(g);
  const ib = inv(b);
  return {
    r: clampByte(-0.574 * ir + 1.43 * ig + 0.144 * ib),
    g: clampByte(0.426 * ir + 0.43 * ig + 0.144 * ib),
    b: clampByte(0.426 * ir + 1.43 * ig - 0.856 * ib),
  };
}

function parseHexChannel(hh: string): number {
  return parseInt(hh, 16);
}

/** Parse #rgb / #rrggbb / #rrggbbaa / rgb() / rgba(). Null = pass through. */
export function parseCssColor(value: string): ParsedColor | null {
  const v = value.trim();
  const hex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(v);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const alpha =
      h.length === 8 ? parseHexChannel(h.slice(6, 8)) / 255 : 1;
    return {
      r: parseHexChannel(h.slice(0, 2)),
      g: parseHexChannel(h.slice(2, 4)),
      b: parseHexChannel(h.slice(4, 6)),
      alpha,
      family: "hex",
    };
  }
  const fn = /^rgba?\(\s*([^)]+)\)$/.exec(v);
  if (fn) {
    const parts = fn[1].split(",").map((p) => p.trim());
    if (parts.length < 3 || parts.length > 4) return null;
    const nums = parts.slice(0, 3).map((p) => Number(p));
    if (nums.some((n) => !Number.isFinite(n))) return null;
    let alpha = 1;
    if (parts.length === 4) {
      alpha = Number(parts[3]);
      if (!Number.isFinite(alpha)) return null;
    }
    return { r: nums[0], g: nums[1], b: nums[2], alpha, family: "rgb" };
  }
  return null;
}

function toHexByte(v: number): string {
  return clampByte(v).toString(16).padStart(2, "0");
}

/**
 * Map a canvas color to its dark-canvas equivalent. Returns null when the
 * value must be left alone (`transparent`, named colors, gradients, garbage).
 * Deliberately NOT idempotent (the filter math is lossy) — Excalidraw only
 * ever flows element → context one way, never read-modify-write.
 */
export function mapColorForDarkCanvas(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const parsed = parseCssColor(value);
  if (!parsed) return null;
  const mapped = applyDarkFilter(parsed.r, parsed.g, parsed.b);
  if (parsed.alpha < 1) {
    return `rgba(${mapped.r}, ${mapped.g}, ${mapped.b}, ${parsed.alpha})`;
  }
  if (parsed.family === "rgb") {
    return `rgb(${mapped.r}, ${mapped.g}, ${mapped.b})`;
  }
  return `#${toHexByte(mapped.r)}${toHexByte(mapped.g)}${toHexByte(mapped.b)}`;
}

interface ContextScope {
  /** Closest .excalidraw container, resolved once per context. */
  container: Element | null;
}

const scopeCache = new WeakMap<CanvasRenderingContext2D, ContextScope>();
let installed = false;

function scopeFor(
  ctx: CanvasRenderingContext2D,
): ContextScope | null {
  let scope = scopeCache.get(ctx);
  if (!scope) {
    const canvas = ctx.canvas as HTMLCanvasElement | null;
    if (!canvas || typeof canvas.closest !== "function") return null;
    scope = { container: canvas.closest(".excalidraw") };
    scopeCache.set(ctx, scope);
  }
  return scope;
}

/** True only for attached Excalidraw canvases while THEIR container is dark. */
function mappingActive(ctx: CanvasRenderingContext2D): boolean {
  const scope = scopeFor(ctx);
  return (
    scope !== null &&
    scope.container !== null &&
    scope.container.classList.contains("theme--dark")
  );
}

type StyleProp = "strokeStyle" | "fillStyle";

/**
 * Install the setter interception once. Safe to import repeatedly; safe
 * without DOM (vitest/jsdom included — installer no-ops when the 2D
 * prototype is absent).
 */
export function installDarkCanvasColors(): void {
  if (installed) return;
  installed = true;
  if (typeof CanvasRenderingContext2D === "undefined") return;
  const proto = CanvasRenderingContext2D.prototype as unknown as Record<
    StyleProp,
    unknown
  >;
  for (const prop of ["strokeStyle", "fillStyle"] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, prop);
    // Unbound refs — invoked with .call(this, …) so the native accessor
    // keeps the real context as receiver (binding here would pin `this`
    // to the prototype and corrupt every set).
    const nativeSet = descriptor?.set;
    const nativeGet = descriptor?.get;
    if (!nativeSet || !nativeGet) continue;
    Object.defineProperty(proto, prop, {
      configurable: true,
      enumerable: descriptor.enumerable,
      get(this: CanvasRenderingContext2D) {
        return nativeGet.call(this);
      },
      set(this: CanvasRenderingContext2D, value: unknown) {
        if (mappingActive(this)) {
          const mapped = mapColorForDarkCanvas(value);
          if (mapped !== null) {
            nativeSet.call(this, mapped);
            return;
          }
        }
        nativeSet.call(this, value);
      },
    });
  }
}

installDarkCanvasColors();
