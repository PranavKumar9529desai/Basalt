/**
 * Dark-mode canvas colors without the fullscreen CSS filter.
 *
 * The pure math and per-instance gating live in `darkCanvasColorMath.ts`;
 * the active vault runtime's drawing state owns the mapper/gating instance,
 * and the setter interception installs lazily on first dark-mapping update.
 */
import { getDrawingFeatureState } from "./drawingFeatureState";

export { applyDarkFilter, parseCssColor } from "./darkCanvasColorMath";

export function mapColorForDarkCanvas(value: unknown): string | null {
  return getDrawingFeatureState()?.colorMapper.mapColor(value) ?? null;
}

export function setDarkCanvasMapping(active: boolean): void {
  const state = getDrawingFeatureState();
  if (!state) return;
  installDarkCanvasColors();
  state.mappingState.setActive(active);
}

export function withDarkCanvasMappingSuspended<T>(run: () => T): T {
  const state = getDrawingFeatureState();
  if (!state) return run();
  return state.mappingState.withSuspended(run);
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
  return getDrawingFeatureState()?.mappingState.decision(detached, containerDark) ?? false;
}

interface ContextScope {
  /** Closest .excalidraw container, resolved once per context. */
  container: Element | null;
}

const CONTEXT_SCOPE = Symbol("basalt.darkCanvasContextScope");
const PROTOTYPE_INSTALLED = Symbol("basalt.darkCanvasPrototypeInstalled");

function scopeFor(ctx: CanvasRenderingContext2D): ContextScope | null {
  const slot = ctx as unknown as Record<symbol, ContextScope | undefined>;
  let scope = slot[CONTEXT_SCOPE];
  if (!scope) {
    const canvas = ctx.canvas as HTMLCanvasElement | null;
    if (!canvas || typeof canvas.closest !== "function") return null;
    scope = { container: canvas.closest(".excalidraw") };
    slot[CONTEXT_SCOPE] = scope;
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

export function installDarkCanvasColors(
  ctor: ContextConstructor | undefined = globalContextConstructor,
): void {
  if (!ctor) return;
  const proto = ctor.prototype as unknown as Record<symbol, boolean | undefined>;
  if (proto[PROTOTYPE_INSTALLED]) return;
  proto[PROTOTYPE_INSTALLED] = true;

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
