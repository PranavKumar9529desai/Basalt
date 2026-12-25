/**
 * Pure dark-canvas color math and per-instance gating factories. This module
 * has no DOM dependency and no module-level mutable state; `darkCanvasColors`
 * owns the singleton used by the renderer, while boot-safe runtimes create
 * isolated instances.
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface ParsedColor extends Rgb {
  alpha: number;
  family: "hex" | "rgb";
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * CSS `invert(93%)` exactly as the spec and tinycolor's cssInvert compute it:
 * out = 0.93 * (255 - v) + 0.07 * v, followed by CSS `hue-rotate(180deg)`.
 */
export function applyDarkFilter(r: number, g: number, b: number): Rgb {
  const inv = (v: number) => 0.93 * (255 - v) + 0.07 * v;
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

export interface DarkCanvasColorMapper {
  mapColor(value: unknown): string | null;
  clearCache(): void;
  cacheSize(): number;
}

/** Per-instance memoized color mapper (scenes have ~5–30 distinct colors). */
export function createDarkCanvasColorMapper(): DarkCanvasColorMapper {
  const colorCache = new Map<string, string>();
  return {
    mapColor(value: unknown): string | null {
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
    },
    clearCache(): void {
      colorCache.clear();
    },
    cacheSize(): number {
      return colorCache.size;
    },
  };
}

export interface DarkCanvasMappingState {
  setActive(active: boolean): void;
  isActive(): boolean;
  withSuspended<T>(run: () => T): T;
  decision(detached: boolean, containerDark: boolean): boolean;
  reset(): void;
}

/** Per-instance dark-surface flag plus export suspension depth counter. */
export function createDarkCanvasMappingState(): DarkCanvasMappingState {
  let darkSurface = false;
  let exportSuspendCount = 0;

  return {
    setActive(active: boolean): void {
      darkSurface = active;
    },
    isActive(): boolean {
      return darkSurface;
    },
    withSuspended<T>(run: () => T): T {
      exportSuspendCount += 1;
      try {
        const out = run();
        if (
          out !== null &&
          (typeof out === "object" || typeof out === "function") &&
          typeof (out as { finally?: unknown }).finally === "function"
        ) {
          return (out as unknown as Promise<unknown>).finally(() => {
            exportSuspendCount -= 1;
          }) as T;
        }
        exportSuspendCount -= 1;
        return out;
      } catch (err) {
        exportSuspendCount -= 1;
        throw err;
      }
    },
    decision(detached: boolean, containerDark: boolean): boolean {
      if (exportSuspendCount > 0) return false;
      if (!darkSurface) return false;
      return detached || containerDark;
    },
    reset(): void {
      darkSurface = false;
      exportSuspendCount = 0;
    },
  };
}
