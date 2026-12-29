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
const PROTOTYPE_PATCH = Symbol("basalt.darkCanvasPrototypePatch");

interface PrototypePatchState {
  count: number;
  originals: Array<{ prop: string; descriptor: PropertyDescriptor }>;
}

type PatchedPrototype = Record<symbol, PrototypePatchState | undefined>;

function patchStateOf(proto: object): PrototypePatchState | undefined {
  return (proto as unknown as PatchedPrototype)[PROTOTYPE_PATCH];
}

function setPatchState(
  proto: object,
  state: PrototypePatchState | undefined,
): void {
  const target = proto as unknown as PatchedPrototype;
  if (state === undefined) delete target[PROTOTYPE_PATCH];
  else target[PROTOTYPE_PATCH] = state;
}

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
function accessorFor(
  proto: object,
  prop: string,
): { descriptor: PropertyDescriptor; accessor: ContextAccessor } | null {
  const descriptor = Object.getOwnPropertyDescriptor(proto, prop);
  if (!descriptor?.get || !descriptor.set) return null;
  return {
    descriptor,
    accessor: {
      enumerable: descriptor.enumerable ?? true,
      get: descriptor.get,
      set: descriptor.set,
    },
  };
}

/** The prototype targeted by `installDarkCanvasColors` (absent on jsdom). */
const globalContextConstructor: ContextConstructor | undefined =
  typeof CanvasRenderingContext2D === "undefined"
    ? undefined
    : CanvasRenderingContext2D;

export function installDarkCanvasColors(
  ctor: ContextConstructor | undefined = globalContextConstructor,
): void {
  if (!ctor) return;
  const proto = ctor.prototype;
  if (patchStateOf(proto)) return;

  const originals: Array<{ prop: string; descriptor: PropertyDescriptor }> = [];

  for (const prop of ["strokeStyle", "fillStyle"] as const) {
    const found = accessorFor(proto, prop);
    if (!found) continue;
    originals.push({ prop, descriptor: found.descriptor });
    const { accessor } = found;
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

  const filterFound = accessorFor(proto, "filter");
  if (filterFound) {
    originals.push({ prop: "filter", descriptor: filterFound.descriptor });
    const filterAccessor = filterFound.accessor;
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

  setPatchState(proto, { count: 0, originals });
}

/** Reference-counted install called when a drawing leaf mounts. */
export function acquireDarkCanvasColors(
  ctor: ContextConstructor | undefined = globalContextConstructor,
): void {
  if (!ctor) return;
  installDarkCanvasColors(ctor);
  const state = patchStateOf(ctor.prototype);
  if (state) state.count += 1;
}

/** Decrement refcount and restore original prototype descriptors at 0. */
export function releaseDarkCanvasColors(
  ctor: ContextConstructor | undefined = globalContextConstructor,
): void {
  if (!ctor) return;
  const proto = ctor.prototype;
  const state = patchStateOf(proto);
  if (!state) return;
  state.count = Math.max(0, state.count - 1);
  if (state.count > 0) return;
  for (const { prop, descriptor } of state.originals) {
    Object.defineProperty(proto, prop, descriptor);
  }
  setPatchState(proto, undefined);
}
