/**
 * Formatting and raw-entry shapes for observation evidence: selectors, rect
 * text, class deltas, attribute value resolution inputs.
 */

export interface ShiftSource {
  node: string;
  from: string;
  to: string;
}

export interface RawShiftEntry {
  startTime?: number;
  value?: number;
  hadRecentInput?: boolean;
  sources?: Array<{
    node?: Node | null;
    previousRect?: DOMRectReadOnly;
    currentRect?: DOMRectReadOnly;
  }>;
}

export interface RawLongFrameEntry {
  startTime?: number;
  duration?: number;
  styleAndLayoutStart?: number;
  blockingDuration?: number;
  scripts?: Array<{
    duration?: number;
    forcedStyleAndLayoutDuration?: number;
    sourceURL?: string;
    sourceFunctionName?: string;
    invoker?: string;
    invokerType?: string;
  }>;
}

export function truncate(value: string, max = 48): string {
  const oneLine = value.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

export function round(value: number, digits = 1): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

export function describeNode(node: Node | null | undefined): string {
  if (!node) return "(unknown)";
  if (node.nodeType === Node.TEXT_NODE) return "#text";
  if (!(node instanceof Element)) return node.nodeName.toLowerCase();
  const id = node.id ? `#${node.id}` : "";
  const classes =
    typeof node.className === "string"
      ? node.className
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 3)
          .map((name) => `.${name}`)
          .join("")
      : "";
  return `${node.tagName.toLowerCase()}${id}${classes}`;
}

export function rectText(rect: DOMRectReadOnly | undefined): string {
  if (!rect) return "(none)";
  return `${Math.round(rect.x)},${Math.round(rect.y)} ${Math.round(rect.width)}x${Math.round(rect.height)}`;
}

export function classDelta(oldValue: string | null, nextValue: string | null): string {
  const before = new Set((oldValue ?? "").split(/\s+/).filter(Boolean));
  const after = new Set((nextValue ?? "").split(/\s+/).filter(Boolean));
  const added = [...after].filter((name) => !before.has(name)).map((name) => `+${name}`);
  const removed = [...before].filter((name) => !after.has(name)).map((name) => `-${name}`);
  return truncate([...added, ...removed].join(" ") || "changed");
}

export function nodeNames(nodes: NodeList): string {
  return Array.from(nodes)
    .slice(0, 4)
    .map((node) => node.nodeName.toLowerCase())
    .join(",");
}

export function findDescriptor(target: object, property: string): PropertyDescriptor | null {
  let current: object | null = target;
  while (current) {
    const descriptor = Object.getOwnPropertyDescriptor(current, property);
    if (descriptor) return descriptor;
    current = Object.getPrototypeOf(current);
  }
  return null;
}
