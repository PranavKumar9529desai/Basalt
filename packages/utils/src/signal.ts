/**
 * The single pure reactive primitive: signals, lazy computed values, effects,
 * batching and untracked reads (ADR-0151). React-free; DOM bindings live in
 * `@workspace/ui`.
 *
 * Semantics:
 * - updates propagate synchronously and glitch-free (diamond effects run once
 *   after all upstream values settle);
 * - computed values are lazy, cached, and guarded by equality;
 * - computed cycles throw `SignalCycleError`;
 * - an effect may dispose itself while running; cleanup runs on disposal or
 *   before the next run and integrates with `DisposableStore`;
 * - effect errors are isolated and reported to `onError` (default
 *   `console.error`) without stopping other effects;
 * - `.get()` outside a tracking scope simply reads the current value.
 */
import type { DisposableStore, IDisposable } from "./disposable";

export type Equals<T> = (a: T, b: T) => boolean;
export type Cleanup = () => void;
export type EffectFn = (onCleanup: (cleanup: Cleanup) => void) => void | Cleanup;

export interface ReadonlySignal<T> {
  /** Reads the current value and subscribes the active effect/computed to it. */
  get(): T;
  /** Reads without subscribing the active effect/computed. */
  peek(): T;
  /**
   * Subscribes to value changes. `immediate` also reports the current value at
   * subscription time. Returns a disposer.
   */
  subscribe(
    listener: (value: T, previous: T | undefined) => void,
    options?: { immediate?: boolean },
  ): Cleanup;
}

export interface Signal<T> extends ReadonlySignal<T> {
  set(value: T): void;
  update(updater: (value: T) => T): void;
}

export interface SignalOptions<T> {
  /** Equality used to skip propagation; defaults to `Object.is`. */
  equals?: Equals<T>;
}

export interface EffectOptions {
  /** Receives errors thrown by the effect or its cleanup; defaults to `console.error`. */
  onError?: (error: unknown) => void;
  /** Registers the effect's disposer on this `DisposableStore`. */
  store?: Pick<DisposableStore, "add">;
}

export interface EffectHandle extends IDisposable {
  readonly disposed: boolean;
  dispose(): void;
}

/** Thrown when a computed graph or effect propagation forms a cycle. */
export class SignalCycleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignalCycleError";
  }
}

type Subscriber = ComputedNode | EffectNode;

interface BaseNode {
  readonly kind: "signal" | "computed" | "effect";
  observers: Set<Subscriber> | null;
  version: number;
}

interface SignalNode<T> extends BaseNode {
  readonly kind: "signal";
  value: T;
  readonly equals: Equals<T>;
}

interface ComputedNode extends BaseNode {
  readonly kind: "computed";
  readonly compute: (previous: unknown) => unknown;
  readonly equals: (a: unknown, b: unknown) => boolean;
  value: unknown;
  hasValue: boolean;
  dirty: boolean;
  evaluating: boolean;
  deps: Map<BaseNode, number>;
  collector: Map<BaseNode, number> | null;
}

interface EffectNode extends BaseNode {
  readonly kind: "effect";
  readonly fn: EffectFn;
  readonly onError: (error: unknown) => void;
  deps: Map<BaseNode, number>;
  collector: Map<BaseNode, number> | null;
  cleanups: Cleanup[];
  hasRun: boolean;
  disposed: boolean;
  running: boolean;
  checking: boolean;
  queued: boolean;
}

let activeSubscriber: Subscriber | null = null;
let batchDepth = 0;
let flushing = false;
const pendingEffects: EffectNode[] = [];
const MAX_EFFECT_RUNS_PER_FLUSH = 100;

function addObserver(dep: BaseNode, subscriber: Subscriber): void {
  if (!dep.observers) dep.observers = new Set();
  dep.observers.add(subscriber);
}

function removeObserver(dep: BaseNode, subscriber: Subscriber): void {
  const observers = dep.observers;
  if (!observers) return;
  observers.delete(subscriber);
  if (observers.size === 0) dep.observers = null;
}

function track(dep: BaseNode): void {
  const subscriber = activeSubscriber;
  if (!subscriber || !subscriber.collector) return;
  subscriber.collector.set(dep, dep.version);
}

function commitDeps(
  subscriber: Subscriber,
  next: Map<BaseNode, number>,
): void {
  const previous = subscriber.deps;
  for (const dep of previous.keys()) {
    if (!next.has(dep)) removeObserver(dep, subscriber);
  }
  for (const dep of next.keys()) {
    if (!previous.has(dep)) addObserver(dep, subscriber);
  }
  subscriber.deps = next;
}

function scheduleEffect(effect: EffectNode): void {
  if (
    effect.disposed ||
    effect.running ||
    effect.checking ||
    effect.queued
  ) {
    return;
  }
  effect.queued = true;
  pendingEffects.push(effect);
}

function isComputedNode(node: BaseNode): node is ComputedNode {
  return node.kind === "computed";
}

function notifyObservers(node: BaseNode): void {
  const observers = node.observers;
  if (!observers) return;
  for (const subscriber of observers) {
    if (subscriber.kind === "computed") {
      if (!subscriber.dirty) {
        subscriber.dirty = true;
        notifyObservers(subscriber);
      }
    } else {
      scheduleEffect(subscriber);
    }
  }
}

function requestFlush(): void {
  if (batchDepth === 0 && !flushing) flushEffects();
}

function reportError(effect: EffectNode, error: unknown): void {
  try {
    effect.onError(error);
  } catch (handlerError) {
    console.error("Error in reactive effect error handler:", handlerError);
  }
}

function runCleanups(effect: EffectNode): void {
  const cleanups = effect.cleanups;
  if (cleanups.length === 0) return;
  effect.cleanups = [];
  for (let index = cleanups.length - 1; index >= 0; index -= 1) {
    try {
      cleanups[index]!();
    } catch (error) {
      reportError(effect, error);
    }
  }
}

function ensureComputed(node: ComputedNode): unknown {
  if (node.evaluating) {
    throw new SignalCycleError(
      "Signal cycle detected: a computed value depends on itself",
    );
  }
  if (!node.dirty && node.hasValue) return node.value;

  node.evaluating = true;
  const previousSubscriber = activeSubscriber;
  const nextDeps = new Map<BaseNode, number>();
  node.collector = nextDeps;
  activeSubscriber = node;
  let result: unknown;
  let failed = false;
  let failure: unknown;
  try {
    result = node.compute(node.hasValue ? node.value : undefined);
  } catch (error) {
    failed = true;
    failure = error;
  } finally {
    activeSubscriber = previousSubscriber;
    node.collector = null;
    node.evaluating = false;
  }

  if (failed) {
    commitDeps(node, nextDeps);
    node.dirty = true;
    throw failure;
  }

  commitDeps(node, nextDeps);
  node.dirty = false;
  if (!node.hasValue) {
    node.hasValue = true;
    node.value = result;
    node.version += 1;
    return result;
  }
  if (!node.equals(node.value, result)) {
    node.value = result;
    node.version += 1;
    notifyObservers(node);
  }
  return node.value;
}

function effectDepsChanged(effect: EffectNode): boolean {
  if (!effect.hasRun) return true;
  effect.checking = true;
  try {
    for (const [dep, recordedVersion] of effect.deps) {
      if (isComputedNode(dep)) ensureComputed(dep);
      if (dep.version !== recordedVersion) return true;
    }
    return false;
  } finally {
    effect.checking = false;
  }
}

function runEffect(effect: EffectNode): void {
  runCleanups(effect);
  if (effect.disposed) return;

  effect.running = true;
  const previousSubscriber = activeSubscriber;
  const nextDeps = new Map<BaseNode, number>();
  effect.collector = nextDeps;
  activeSubscriber = effect;
  let returnedCleanup: void | Cleanup = undefined;
  try {
    returnedCleanup = effect.fn((cleanup) => {
      if (typeof cleanup === "function") effect.cleanups.push(cleanup);
    });
  } catch (error) {
    reportError(effect, error);
  } finally {
    activeSubscriber = previousSubscriber;
    effect.collector = null;
    effect.running = false;
  }

  if (typeof returnedCleanup === "function") {
    effect.cleanups.push(returnedCleanup);
  }

  effect.hasRun = true;
  if (effect.disposed) {
    runCleanups(effect);
    return;
  }

  commitDeps(effect, nextDeps);

  // An effect may have written a value it already read during this run. Its
  // own notification was skipped while running, so re-check its deps now.
  let stale = false;
  try {
    for (const [dep, recordedVersion] of effect.deps) {
      if (isComputedNode(dep)) ensureComputed(dep);
      if (dep.version !== recordedVersion) {
        stale = true;
        break;
      }
    }
  } catch (error) {
    reportError(effect, error);
  }
  if (stale) scheduleEffect(effect);
}

function flushEffects(): void {
  if (flushing) return;
  flushing = true;
  const runs = new Map<EffectNode, number>();
  try {
    while (pendingEffects.length > 0) {
      const effect = pendingEffects.shift()!;
      effect.queued = false;
      if (effect.disposed) continue;

      let changed: boolean;
      try {
        changed = effectDepsChanged(effect);
      } catch (error) {
        reportError(effect, error);
        continue;
      }
      if (!changed) continue;

      const count = (runs.get(effect) ?? 0) + 1;
      if (count > MAX_EFFECT_RUNS_PER_FLUSH) {
        throw new SignalCycleError(
          "Signal cycle detected: an effect kept re-triggering itself during one propagation",
        );
      }
      runs.set(effect, count);
      runEffect(effect);
    }
  } finally {
    flushing = false;
    if (pendingEffects.length > 0) {
      for (const effect of pendingEffects) effect.queued = false;
      pendingEffects.length = 0;
    }
  }
}

/** Creates a mutable signal. Reads are tracked only inside a computation/effect. */
export function signal<T>(
  initial: T,
  options: SignalOptions<T> = {},
): Signal<T> {
  const equals = options.equals ?? Object.is;
  const node: SignalNode<T> = {
    kind: "signal",
    value: initial,
    equals,
    observers: null,
    version: 0,
  };
  const read = (): T => {
    track(node);
    return node.value;
  };
  const set = (value: T): void => {
    if (equals(node.value, value)) return;
    node.value = value;
    node.version += 1;
    notifyObservers(node);
    requestFlush();
  };
  return {
    get: read,
    peek: () => untrack(read),
    subscribe(listener, subscribeOptions) {
      let initialized = false;
      let previous: T | undefined;
      const handle = effect(() => {
        const value = read();
        if (!initialized) {
          initialized = true;
          previous = value;
          if (subscribeOptions?.immediate) {
            untrack(() => listener(value, undefined));
          }
          return;
        }
        const previousValue = previous;
        previous = value;
        if (equals(previousValue as T, value)) return;
        untrack(() => listener(value, previousValue));
      });
      return () => handle.dispose();
    },
    set,
    update(updater) {
      set(updater(node.value));
    },
  };
}

/**
 * Creates a lazy computed value. It recomputes only when read after a dependency
 * changed, and notifies observers only when the equality guard accepts a change.
 */
export function computed<T>(
  compute: (previous: T | undefined) => T,
  options: SignalOptions<T> = {},
): ReadonlySignal<T> {
  const node: ComputedNode = {
    kind: "computed",
    compute: (previous) => compute(previous as T | undefined),
    equals: (a, b) => (options.equals ?? Object.is)(a as T, b as T),
    value: undefined,
    hasValue: false,
    dirty: true,
    evaluating: false,
    deps: new Map(),
    collector: null,
    observers: null,
    version: 0,
  };
  const read = (): T => {
    const value = ensureComputed(node) as T;
    track(node);
    return value;
  };
  return {
    get: read,
    peek: () => untrack(read),
    subscribe(listener, subscribeOptions) {
      let initialized = false;
      let previous: T | undefined;
      const handle = effect(() => {
        const value = read();
        if (!initialized) {
          initialized = true;
          previous = value;
          if (subscribeOptions?.immediate) {
            untrack(() => listener(value, undefined));
          }
          return;
        }
        const previousValue = previous;
        previous = value;
        if (node.equals(previousValue, value)) return;
        untrack(() => listener(value, previousValue));
      });
      return () => handle.dispose();
    },
  };
}

/**
 * Runs `fn` immediately and again whenever a tracked signal changes. Cleanup
 * may be registered through `onCleanup` or returned from `fn`; the disposer
 * returned in the handle runs cleanup and detaches the effect.
 */
export function effect(fn: EffectFn, options: EffectOptions = {}): EffectHandle {
  const node: EffectNode = {
    kind: "effect",
    fn,
    onError: options.onError ?? ((error) => console.error(error)),
    deps: new Map(),
    collector: null,
    cleanups: [],
    hasRun: false,
    disposed: false,
    running: false,
    checking: false,
    queued: false,
    observers: null,
    version: 0,
  };
  const handle: EffectHandle = {
    get disposed() {
      return node.disposed;
    },
    dispose() {
      if (node.disposed) return;
      node.disposed = true;
      node.queued = false;
      for (const dep of node.deps.keys()) removeObserver(dep, node);
      node.deps = new Map();
      if (!node.running) runCleanups(node);
    },
  };
  options.store?.add(handle);
  scheduleEffect(node);
  requestFlush();
  return handle;
}

/**
 * Compatibility adapter exposing the `getState` / `setState` / `subscribe`
 * store shape over one `Signal<T>`. State and listeners live on the signal;
 * callers construct one instance per owner (host, vault runtime, or test).
 */
export interface SignalStore<T extends object> {
  readonly state: Signal<T>;
  getState(): T;
  setState(
    partial: Partial<T> | ((state: T) => Partial<T> | null | undefined),
  ): void;
  subscribe(listener: (state: T, previous: T) => void): Cleanup;
  subscribe<S>(
    selector: (state: T) => S,
    listener: (selected: S, previous: S) => void,
  ): Cleanup;
}

export function createSignalStore<T extends object>(
  initializer: (
    set: (partial: Partial<T> | ((state: T) => Partial<T>)) => void,
    get: () => T,
  ) => T,
): SignalStore<T> {
  const state = signal<T>({} as T);
  const get = (): T => state.peek();
  const set = (
    partial: Partial<T> | ((current: T) => Partial<T> | null | undefined),
  ): void => {
    const previous = state.peek();
    const patch = typeof partial === "function" ? partial(previous) : partial;
    if (!patch) return;
    // Preserve property descriptors so lazy getters on projected state stay
    // lazy across updates instead of being invoked by object spread.
    const next = {} as T;
    Object.defineProperties(next, Object.getOwnPropertyDescriptors(previous));
    Object.defineProperties(next, Object.getOwnPropertyDescriptors(patch));
    state.set(next);
  };
  state.set(initializer(set, get));

  return {
    state,
    getState: get,
    setState: set,
    subscribe(
      listenerOrSelector: ((state: T, previous: T) => void) | ((state: T) => unknown),
      selectorListener?: (selected: unknown, previous: unknown) => void,
    ): Cleanup {
      if (typeof selectorListener === "function") {
        const selector = listenerOrSelector as (state: T) => unknown;
        let selected = selector(state.peek());
        return state.subscribe((next) => {
          const nextSelected = selector(next);
          if (Object.is(nextSelected, selected)) return;
          const previousSelected = selected;
          selected = nextSelected;
          selectorListener(nextSelected, previousSelected);
        });
      }
      const listener = listenerOrSelector as (state: T, previous: T) => void;
      return state.subscribe((next, previous) => {
        listener(next, previous as T);
      });
    },
  };
}

/** Runs `fn` without tracking any signal reads it performs. */
export function untrack<T>(fn: () => T): T {
  const previousSubscriber = activeSubscriber;
  activeSubscriber = null;
  try {
    return fn();
  } finally {
    activeSubscriber = previousSubscriber;
  }
}

/**
 * Runs `fn` while deferring effect execution until the outermost batch ends.
 * Signal values update immediately inside the batch.
 */
export function batch<T>(fn: () => T): T {
  batchDepth += 1;
  let result: T;
  try {
    result = fn();
  } finally {
    batchDepth -= 1;
    if (batchDepth === 0) flushEffects();
  }
  return result;
}
