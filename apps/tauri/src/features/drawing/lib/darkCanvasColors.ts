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
 * The math is the exact CSS filter chain, verified against upstream's own
 * golden values (excalidraw#10578 merged Jan 2026 — `applyDarkModeFilter` in
 * `packages/common/src/colors.ts`; master only, absent from the 0.18.1 we
 * pin). Our tests pin the same expected values, so output stays pixel-
 * identical to Excalidraw's official dark mode until we can upgrade past it.
 *
 * Two Excalidraw canvas classes exist and both must map:
 * - Attached canvases (the live drawing surface) — gated on their
 *   `.excalidraw.theme--dark` container class, read live per set.
 * - Detached per-element cache canvases (`generateElementCanvas`) — created
 *   once per element with NO `.excalidraw` ancestor, so the wrapper syncs a
 *   global `darkSurface` flag during its render pass (before Excalidraw
 *   paints). Cache canvases regenerate whenever the theme flips, so the flag
 *   is toggle-safe.
 *
 * Images are inverted a second way, in JS: in dark theme
 * `generateElementCanvas` sets `ctx.filter = IMAGE_INVERT_FILTER`
 * (`invert(100%) hue-rotate(180deg) saturate(1.25)`) right before drawing an
 * image element, so the pixels are inverted while the detached cache canvas
 * is built and the live canvas blits them afterwards. No CSS rule can undo
 * that, so the same install also intercepts the `filter` setter and pins it
 * to `none` whenever the mapping owns the surface — pasted and dropped
 * images then render exactly as stored.
 *
 * Exports are the exception: Excalidraw's own export engine darkens its
 * canvases via `ctx.filter` in bootstrapCanvas, so mapped colors there would
 * double-invert. `withDarkCanvasMappingSuspended` brackets every export and
 * paints raw; SVG/PNG downloads and `![[drawing]]` embeds behave exactly as
 * before the interception existed.
 *
 * Why this is safe:
 * - Output is pixel-identical to the CSS filter (and to upstream #10578).
 * - Stored scene data is untouched (mapping is render-time only), so files
 *   stay Obsidian-compatible.
 * - Results are memoized per input string — a scene has a handful of
 *   distinct colors, so the map stays tiny and sets stay ~100ns.
 * - Non-string styles (gradients/patterns) and unparseable values pass
 *   through untouched.
 *
 * Known boundaries:
 * - Named/hsl colors are not parsed (Excalidraw normalizes element colors to
 *   hex/rgb; upstream parses any CSS color via tinycolor2 — no consumer for
 *   that breadth in Basalt today).
 * - The dark-surface flag is a plain boolean, not refcounted: with multiple
 *   drawing leaves mounted, unmounting one resets the flag unless another
 *   wrapper re-renders. Cache repaints only happen on theme change in the
 *   remaining leaf, and all leaves share one app theme — see README.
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
 * CSS `invert(93%)` exactly as the spec and tinycolor's cssInvert compute it:
 * out = 0.93 * (255 - v) + 0.07 * v. (Not `0.93*(255-v)+v` — that earlier
 * variant kept white white; the real filter turns white #ffffff into
 * #121212, and upstream's golden tests pin that.)
 * Then CSS `hue-rotate(180deg)` (cos = -1, sin = 0) applied left-to-right.
 * Grayscale is preserved by the rotation, so black maps to light gray and
 * white maps to dark gray — matching the filtered appearance exactly.
 */
export function applyDarkFilter(r: number, g: number, b: number): Rgb {
  const inv = (v: number) => 0.93 * (255 - v) + 0.07 * v;
  // Round at the invert stage exactly like upstream's cssInvert, so every
  // golden value matches byte-for-byte (full-precision rotation drifts ±1 on
  // hue-rotated channels, e.g. #0000ff: #ceceff vs #cdcdff).
  const ir = clampByte(inv(r));
  const ig = clampByte(inv(g));
  const ib = clampByte(inv(b));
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
    const alpha = h.length === 8 ? parseHexChannel(h.slice(6, 8)) / 255 : 1;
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

/** Memoized mapped output per input string (scenes have ~5–30 distinct colors). */
const colorCache = new Map<string, string>();

/**
 * Map a canvas color to its dark-canvas equivalent. Returns null when the
 * value must be left alone (`transparent`, named colors, gradients, garbage).
 * Deliberately NOT idempotent (the filter math is lossy) — Excalidraw only
 * ever flows element → context one way, never read-modify-write.
 */
export function mapColorForDarkCanvas(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cached = colorCache.get(value);
  if (cached !== undefined) return cached;
  const parsed = parseCssColor(value);
  if (!parsed) return null;
  const mapped = applyDarkFilter(parsed.r, parsed.g, parsed.b);
  let out: string;
  if (parsed.alpha < 1) {
    out = `rgba(${mapped.r}, ${mapped.g}, ${mapped.b}, ${parsed.alpha})`;
  } else if (parsed.family === "rgb") {
    out = `rgb(${mapped.r}, ${mapped.g}, ${mapped.b})`;
  } else {
    out = `#${toHexByte(mapped.r)}${toHexByte(mapped.g)}${toHexByte(mapped.b)}`;
  }
  colorCache.set(value, out);
  return out;
}

/**
 * True while a dark drawing surface is mounted. Synced by the drawing
 * wrapper during render (never in effects — cache canvases repaint inside
 * Excalidraw's render commit, before any effect runs).
 */
let darkSurface = false;

export function setDarkCanvasMapping(active: boolean): void {
  darkSurface = active;
}

/**
 * Depth counter for export brackets. Excalidraw's export engine paints its
 * own canvases with `ctx.filter` dark inversion in bootstrapCanvas; while the
 * counter is above zero, mapping is fully disabled so exports paint raw.
 */
let exportSuspendCount = 0;

/**
 * Run `run` with dark-color mapping suspended. Async-aware: the suspension
 * stays active until the returned promise settles, because exportToSvg/
 * exportToBlob paint inside their async pipeline.
 */
export function withDarkCanvasMappingSuspended<T>(run: () => T): T {
  exportSuspendCount += 1;
  try {
    const out = run();
    if (out instanceof Promise) {
      return out.finally(() => {
        exportSuspendCount -= 1;
      }) as T;
    }
    exportSuspendCount -= 1;
    return out;
  } catch (err) {
    exportSuspendCount -= 1;
    throw err;
  }
}

/**
 * Pure gating logic (exported for tests). Detached contexts (per-element
 * cache canvases) map while a dark surface is mounted and no export is in
 * flight; attached contexts additionally require their container to be dark.
 */
export function mappingDecision(
  detached: boolean,
  containerDark: boolean,
): boolean {
  if (exportSuspendCount > 0) return false;
  if (!darkSurface) return false;
  return detached || containerDark;
}

interface ContextScope {
  /** Closest .excalidraw container, resolved once per context. */
  container: Element | null;
}

const scopeCache = new WeakMap<CanvasRenderingContext2D, ContextScope>();
/** One install per prototype; tests install into a fake one. */
const installedPrototypes = new WeakSet<object>();

function scopeFor(ctx: CanvasRenderingContext2D): ContextScope | null {
  let scope = scopeCache.get(ctx);
  if (!scope) {
    const canvas = ctx.canvas as HTMLCanvasElement | null;
    if (!canvas || typeof canvas.closest !== "function") return null;
    scope = { container: canvas.closest(".excalidraw") };
    scopeCache.set(ctx, scope);
  }
  return scope;
}

/** Attached canvases gate on their container class; detached ones on the flag. */
function mappingActive(ctx: CanvasRenderingContext2D): boolean {
  const scope = scopeFor(ctx);
  if (scope === null) return false;
  if (scope.container !== null) {
    return mappingDecision(
      false,
      scope.container.classList.contains("theme--dark"),
    );
  }
  return mappingDecision(true, false);
}

type ContextConstructor = { prototype: object };

interface ContextAccessor {
  enumerable: boolean;
  get: () => unknown;
  set: (value: unknown) => void;
}

/** Live get/set pair for a 2D-context property, or null when it has none. */
function accessorFor(proto: object, prop: string): ContextAccessor | null {
  const descriptor = Object.getOwnPropertyDescriptor(proto, prop);
  if (!descriptor?.get || !descriptor.set) return null;
  // Unbound refs — invoked with .call(this, …) so the native accessor keeps
  // the real context as receiver (binding here would pin `this` to the
  // prototype and corrupt every set).
  return {
    enumerable: descriptor.enumerable ?? true,
    get: descriptor.get,
    set: descriptor.set,
  };
}

/** The prototype the eager install below targets (absent on jsdom). */
const globalContextConstructor: ContextConstructor | undefined =
  typeof CanvasRenderingContext2D === "undefined"
    ? undefined
    : CanvasRenderingContext2D;

/**
 * Install the setter interception once per context prototype. Safe to import
 * repeatedly; safe without DOM (vitest/jsdom included — the installer no-ops
 * when the 2D prototype is absent). The constructor parameter exists for
 * tests, which exercise the interceptors against a fake prototype.
 */
export function installDarkCanvasColors(
  ctor: ContextConstructor | undefined = globalContextConstructor,
): void {
  if (!ctor || installedPrototypes.has(ctor.prototype)) return;
  installedPrototypes.add(ctor.prototype);
  const proto = ctor.prototype;

  for (const prop of ["strokeStyle", "fillStyle"] as const) {
    const accessor = accessorFor(proto, prop);
    if (!accessor) continue;
    Object.defineProperty(proto, prop, {
      configurable: true,
      enumerable: accessor.enumerable,
      get(this: CanvasRenderingContext2D) {
        return accessor.get.call(this);
      },
      set(this: CanvasRenderingContext2D, value: unknown) {
        if (mappingActive(this)) {
          const mapped = mapColorForDarkCanvas(value);
          if (mapped !== null) {
            accessor.set.call(this, mapped);
            return;
          }
        }
        accessor.set.call(this, value);
      },
    });
  }

  // Excalidraw 0.18.1 inverts image elements a second way, in JS: in dark
  // theme `generateElementCanvas` sets `ctx.filter = IMAGE_INVERT_FILTER`
  // ("invert(100%) hue-rotate(180deg) saturate(1.25)") before drawing the
  // image, so the invert is baked into the per-element cache canvas the live
  // canvas later blits — no CSS rule can undo those pixels. While our mapping
  // owns a surface, pixels must stay raw. Exports are exempt automatically:
  // mappingActive() is false inside withDarkCanvasMappingSuspended, leaving
  // Excalidraw's own export filter intact.
  const filterAccessor = accessorFor(proto, "filter");
  if (filterAccessor) {
    Object.defineProperty(proto, "filter", {
      configurable: true,
      enumerable: filterAccessor.enumerable,
      get(this: CanvasRenderingContext2D) {
        return filterAccessor.get.call(this);
      },
      set(this: CanvasRenderingContext2D, value: unknown) {
        filterAccessor.set.call(this, mappingActive(this) ? "none" : value);
      },
    });
  }
}

installDarkCanvasColors();
