/**
 * Shared motion evidence for layout audits and probes: WAAPI/CSS animation
 * records plus drag ghost, drop indicator and drag shield geometry.
 */

export interface MotionBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type AnimationKind = "css-animation" | "css-transition" | "waapi";

export interface AnimationRecord {
  kind: AnimationKind;
  name: string;
  target: string;
  targetRole: string | null;
  playState: string;
  currentTime: number | null;
  durationMs: number | null;
  iterations: number | null;
  playbackRate: number;
  pending: boolean;
  box: MotionBox | null;
}

export interface DragGhostRecord {
  kind: string;
  box: MotionBox | null;
  textSample: string;
  attributes: Record<string, string>;
}

export interface DropIndicatorRecord {
  kind: string;
  box: MotionBox | null;
  attributes: Record<string, string>;
}

export interface DragShieldRecord {
  present: boolean;
  box: MotionBox | null;
}

export interface DragEvidence {
  dragGhosts: DragGhostRecord[];
  dropIndicators: DropIndicatorRecord[];
  dragShield: DragShieldRecord;
}

export function rectToBox(rect: {
  x?: number;
  y?: number;
  left?: number;
  top?: number;
  width: number;
  height: number;
}): MotionBox {
  const x = rect.x ?? rect.left ?? 0;
  const y = rect.y ?? rect.top ?? 0;
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}

export function rectBox(el: Element | null): MotionBox | null {
  if (!el) return null;
  return rectToBox(el.getBoundingClientRect());
}

function describeElement(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const id = el.id ? `#${el.id}` : "";
  const reflowKey = el.getAttribute("data-reflow-key");
  const key = reflowKey ? `[reflow=${reflowKey}]` : "";
  const role = el.getAttribute("role");
  const rolePart = role ? `[role=${role}]` : "";
  return `${tag}${id}${rolePart}${key}`;
}

function animationKind(animation: Animation): AnimationKind {
  if (typeof CSSAnimation !== "undefined" && animation instanceof CSSAnimation) {
    return "css-animation";
  }
  if (typeof CSSTransition !== "undefined" && animation instanceof CSSTransition) {
    return "css-transition";
  }
  return "waapi";
}

function animationName(animation: Animation, kind: AnimationKind): string {
  if (kind === "css-animation") {
    const css = (animation as CSSAnimation).animationName;
    if (css) return css;
  }
  if (kind === "css-transition") {
    const property = (animation as CSSTransition).transitionProperty;
    if (property) return property;
  }
  const raw = animation as unknown as {
    id?: unknown;
    animationName?: unknown;
  };
  if (typeof raw.id === "string" && raw.id.trim()) return raw.id;
  if (typeof raw.animationName === "string" && raw.animationName.trim()) {
    return raw.animationName;
  }
  const ctor =
    typeof (animation as { constructor?: { name?: string } }).constructor
      ?.name === "string"
      ? (animation as { constructor: { name: string } }).constructor.name
      : "";
  if (ctor && ctor !== "Object" && ctor !== "Animation") return ctor;
  return "waapi";
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(value * 10) / 10
    : null;
}

function recordFor(
  animation: Animation,
  fallbackTarget: Element,
): AnimationRecord | null {
  if (!animation || typeof animation !== "object") return null;
  const kind = animationKind(animation);
  const effect = (
    animation as unknown as {
      effect?: {
        target?: Element | null;
        getComputedTiming?: () => Record<string, unknown>;
        getTiming?: () => Record<string, unknown>;
      } | null;
    }
  ).effect;
  const target =
    effect?.target instanceof Element ? effect.target : fallbackTarget;
  let computed: Record<string, unknown> | undefined;
  try {
    computed = effect?.getComputedTiming?.() ?? effect?.getTiming?.();
  } catch {
    computed = undefined;
  }
  const capture = animation as unknown as {
    playState?: unknown;
    currentTime?: unknown;
    playbackRate?: unknown;
    pending?: unknown;
  };
  const durationValue = computed?.duration;
  const iterationsValue = computed?.iterations;
  return {
    kind,
    name: animationName(animation, kind),
    target: describeElement(target),
    targetRole: target.getAttribute("role"),
    playState:
      typeof capture.playState === "string" ? capture.playState : "unknown",
    currentTime: numberOrNull(capture.currentTime),
    durationMs: numberOrNull(durationValue),
    iterations:
      typeof iterationsValue === "number" && Number.isFinite(iterationsValue)
        ? iterationsValue
        : null,
    playbackRate:
      typeof capture.playbackRate === "number" &&
      Number.isFinite(capture.playbackRate)
        ? capture.playbackRate
        : 1,
    pending: capture.pending === true,
    box: rectBox(target),
  };
}

type AnimationSource = Element & {
  getAnimations?: () => Animation[];
};

export function collectAnimations(
  root: Element | null,
  max = 40,
): AnimationRecord[] {
  if (!root) return [];
  const seen = new Set<object>();
  const records: AnimationRecord[] = [];
  const visit = (el: Element) => {
    if (records.length >= max) return;
    const source = el as AnimationSource;
    if (typeof source.getAnimations !== "function") return;
    let list: Animation[] = [];
    try {
      const value = source.getAnimations();
      if (Array.isArray(value)) list = value;
    } catch {
      return;
    }
    for (const animation of list) {
      if (records.length >= max) return;
      if (!animation || typeof animation !== "object") continue;
      if (seen.has(animation)) continue;
      seen.add(animation);
      const record = recordFor(animation, el);
      if (record) records.push(record);
    }
  };
  visit(root);
  let visited = 0;
  for (const el of Array.from(root.querySelectorAll("*"))) {
    if (records.length >= max || visited >= 600) break;
    visited += 1;
    visit(el);
  }
  return records;
}

const GHOST_SELECTORS: ReadonlyArray<{ kind: string; selector: string }> = [
  { kind: "file", selector: "[data-file-drag-ghost]" },
  { kind: "base-row", selector: "[data-row-drag-ghost]" },
  { kind: "base-column", selector: "[data-column-drag-ghost]" },
  { kind: "workspace", selector: ".workspace-drag-ghost" },
  { kind: "bookmark", selector: '[data-testid="bookmark-drag-ghost"]' },
  { kind: "generic", selector: "[data-drag-ghost]" },
];

const INDICATOR_SELECTORS: ReadonlyArray<{ kind: string; selector: string }> = [
  { kind: "column-drop", selector: "[data-column-drop-indicator]" },
  { kind: "bookmark-drop", selector: '[data-testid="bookmark-drop-indicator"]' },
  { kind: "workspace-drop", selector: ".workspace-drop-overlay" },
  { kind: "generic", selector: "[data-drop-indicator]" },
];

function attributesOf(el: Element): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of [
    "class",
    "role",
    "data-testid",
    "data-drop-kind",
    "data-drop-side",
    "data-drop-direction",
    "data-column-drop-indicator",
    "data-file-drag-ghost",
    "data-row-drag-ghost",
    "data-column-drag-ghost",
  ]) {
    const value = el.getAttribute(name);
    if (value) out[name] = value.slice(0, 120);
  }
  return out;
}

export function collectDragEvidence(
  root: ParentNode = document,
): DragEvidence {
  const dragGhosts: DragGhostRecord[] = [];
  const ghostSeen = new Set<Element>();
  for (const entry of GHOST_SELECTORS) {
    for (const el of Array.from(root.querySelectorAll<HTMLElement>(entry.selector))) {
      if (ghostSeen.has(el)) continue;
      ghostSeen.add(el);
      const column = el.getAttribute("data-column-drag-ghost");
      dragGhosts.push({
        kind: column ? `${entry.kind}:${column}` : entry.kind,
        box: rectBox(el),
        textSample: (el.textContent ?? "").trim().slice(0, 48),
        attributes: attributesOf(el),
      });
    }
  }
  const dropIndicators: DropIndicatorRecord[] = [];
  const indicatorSeen = new Set<Element>();
  for (const entry of INDICATOR_SELECTORS) {
    for (const el of Array.from(root.querySelectorAll<HTMLElement>(entry.selector))) {
      if (indicatorSeen.has(el)) continue;
      indicatorSeen.add(el);
      const kindAttr = el.getAttribute("data-drop-kind");
      dropIndicators.push({
        kind: kindAttr ? `${entry.kind}:${kindAttr}` : entry.kind,
        box: rectBox(el),
        attributes: attributesOf(el),
      });
    }
  }
  const shieldEl = root.querySelector("[data-drag-shield]");
  return {
    dragGhosts,
    dropIndicators,
    dragShield: {
      present: shieldEl !== null,
      box: rectBox(shieldEl),
    },
  };
}
