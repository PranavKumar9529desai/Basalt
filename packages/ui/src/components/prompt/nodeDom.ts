/**
 * Narrow React-element-to-DOM bridge for the imperative prompt rows. Covers
 * host elements, fragments, memo wrappers and hook-free function components.
 * Class components and forwardRef/lazy wrappers throw, keeping callers on
 * DOM/DOM-factory props or the pure icon components.
 */
import type { ReactElement, ReactNode } from "react";

const SVG_TAGS = new Set([
  "svg",
  "g",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "defs",
  "clipPath",
  "mask",
  "use",
  "linearGradient",
  "radialGradient",
  "stop",
]);

const SVG_ATTR_NAMES: Record<string, string> = {
  strokeWidth: "stroke-width",
  strokeLinecap: "stroke-linecap",
  strokeLinejoin: "stroke-linejoin",
  strokeDasharray: "stroke-dasharray",
  strokeDashoffset: "stroke-dashoffset",
  strokeMiterlimit: "stroke-miterlimit",
  fillRule: "fill-rule",
  clipRule: "clip-rule",
  clipPath: "clip-path",
  textAnchor: "text-anchor",
  fontSize: "font-size",
  fontWeight: "font-weight",
  fontFamily: "font-family",
  xmlSpace: "xml:space",
  xmlnsXlink: "xmlns:xlink",
};

const HTML_ATTR_NAMES: Record<string, string> = {
  className: "class",
  htmlFor: "for",
  tabIndex: "tabindex",
  readOnly: "readonly",
  autoFocus: "autofocus",
  autoComplete: "autocomplete",
  autoCapitalize: "autocapitalize",
  autoCorrect: "autocorrect",
  spellCheck: "spellcheck",
  inputMode: "inputmode",
  enterKeyHint: "enterkeyhint",
};

function isElement(value: unknown): value is ReactElement<Record<string, unknown>> {
  return (
    typeof value === "object" &&
    value !== null &&
    "$$typeof" in value &&
    "props" in value &&
    "type" in value
  );
}

function isDomNode(value: unknown): value is Node {
  return (
    typeof value === "object" &&
    value !== null &&
    "nodeType" in value &&
    typeof (value as { nodeType?: unknown }).nodeType === "number"
  );
}

function resolveElementType(
  type: ReactElement["type"],
): { render: ((props: Record<string, unknown>) => ReactNode) | null; host: unknown } {
  if (typeof type === "function") {
    if (/^class\s/.test(Function.prototype.toString.call(type))) {
      throw new Error("nodeDom: class components are not supported");
    }
    return { render: type as (props: Record<string, unknown>) => ReactNode, host: null };
  }
  if (typeof type === "object" && type !== null) {
    if ("type" in type) {
      return resolveElementType((type as { type: ReactElement["type"] }).type);
    }
    throw new Error(
      "nodeDom: unsupported React element type (use host elements or plain function components)",
    );
  }
  return { render: null, host: type };
}

function setAttribute(el: Element, name: string, value: unknown, inSvg: boolean): void {
  if (
    name === "key" ||
    name === "ref" ||
    name === "children" ||
    name === "dangerouslySetInnerHTML" ||
    name === "suppressHydrationWarning"
  ) {
    return;
  }
  if (name === "style" && typeof value === "object" && value !== null) {
    const style = (el as HTMLElement).style;
    for (const [prop, raw] of Object.entries(value as Record<string, unknown>)) {
      if (raw === null || raw === undefined) continue;
      const cssName = prop.startsWith("--")
        ? prop
        : prop.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      style.setProperty(cssName, String(raw));
    }
    return;
  }
  if (value === null || value === undefined || value === false) return;
  let attrName = name;
  if (name === "className") {
    attrName = "class";
  } else if (inSvg) {
    attrName = SVG_ATTR_NAMES[name] ?? name;
  } else {
    attrName = HTML_ATTR_NAMES[name] ?? name;
  }
  if (value === true) {
    el.setAttribute(attrName, "");
    return;
  }
  el.setAttribute(attrName, String(value));
}

function appendElement(
  parent: Node,
  element: ReactElement<Record<string, unknown>>,
  doc: Document,
  inSvg: boolean,
): void {
  const { render, host } = resolveElementType(element.type);
  if (render) {
    const output = render(element.props);
    appendNode(parent, output, doc, inSvg);
    return;
  }
  if (typeof host === "symbol") {
    appendNode(parent, element.props.children as ReactNode, doc, inSvg);
    return;
  }
  if (typeof host !== "string") return;
  const childInSvg = inSvg || host === "svg" || (inSvg && SVG_TAGS.has(host));
  const node = childInSvg
    ? doc.createElementNS("http://www.w3.org/2000/svg", host)
    : doc.createElement(host);
  const html = element.props.dangerouslySetInnerHTML as
    | { __html?: string }
    | undefined;
  for (const [name, value] of Object.entries(element.props)) {
    setAttribute(node, name, value, childInSvg);
  }
  if (html && typeof html.__html === "string") {
    node.innerHTML = html.__html;
  } else {
    appendNode(node, element.props.children as ReactNode, doc, childInSvg);
  }
  parent.appendChild(node);
}

function appendNode(
  parent: Node,
  node: ReactNode,
  doc: Document,
  inSvg: boolean,
): void {
  if (node === null || node === undefined || typeof node === "boolean") return;
  if (typeof node === "string" || typeof node === "number") {
    parent.appendChild(doc.createTextNode(String(node)));
    return;
  }
  if (Array.isArray(node)) {
    for (const child of node) appendNode(parent, child as ReactNode, doc, inSvg);
    return;
  }
  if (isDomNode(node)) {
    parent.appendChild(node);
    return;
  }
  if (isElement(node)) {
    appendElement(parent, node, doc, inSvg);
  }
}

/** Appends a React node descriptor to `parent` as plain DOM (no React runtime). */
export function appendReactNode(
  parent: Node,
  node: ReactNode,
  doc: Document = parent.ownerDocument ?? document,
): void {
  appendNode(parent, node, doc, false);
}

/** Builds a detached container holding the rendered React node descriptor. */
export function renderReactNode(
  node: ReactNode,
  doc: Document = document,
): DocumentFragment {
  const fragment = doc.createDocumentFragment();
  appendNode(fragment, node, doc, false);
  return fragment;
}
