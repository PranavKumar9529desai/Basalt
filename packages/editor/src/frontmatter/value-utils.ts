/**
 * Pure frontmatter VALUE helpers — type narrowing, display formatting, and
 * edit coercion, separated from the DOM widget so they stay unit-testable
 * without a CM view.
 */
import type { FrontmatterValue } from "../types";
import { isNullValue } from "./utils";

/** Narrow a `FrontmatterValue` to a specific internally-tagged variant. */
export function hasType<T extends FrontmatterValue["type"]>(
  v: FrontmatterValue,
  t: T,
): v is Extract<FrontmatterValue, { type: T }> {
  return v.type === t;
}

/** Human-readable form of a value for input fields. */
export function displayValue(v: FrontmatterValue): string {
  if (isNullValue(v)) return "";
  if (hasType(v, "text")) return v.value;
  if (hasType(v, "link")) return `[[${v.name}]]`;
  if (hasType(v, "number")) return String(v.value);
  if (hasType(v, "checkbox")) return v.value ? "true" : "false";
  if (hasType(v, "date")) return v.value;
  if (hasType(v, "datetime")) return v.value;
  if (hasType(v, "list")) return v.items.map(displayValue).join(", ");
  return "";
}

/** Infer a value type from free text (used when adding a new property). */
export function inferValue(text: string): FrontmatterValue {
  const t = text.trim();
  if (t === "") return { type: "null" };
  if (/^-?\d+(\.\d+)?$/.test(t)) return { type: "number", value: Number(t) };
  if (t === "true" || t === "false")
    return { type: "checkbox", value: t === "true" };
  const link = t.match(/^\[\[(.+)\]\]$/);
  if (link) return { type: "link", name: link[1], path: link[1] };
  return { type: "text", value: t };
}

/**
 * Coerce edited text back into the property's existing type so a Date/Number/
 * Link field keeps its type across edits (only new properties infer a type).
 */
export function coerce(
  text: string,
  original?: FrontmatterValue,
): FrontmatterValue {
  const t = text.trim();
  if (!original) return inferValue(t);
  if (hasType(original, "number")) {
    const n = Number(t);
    return Number.isNaN(n)
      ? { type: "text", value: t }
      : { type: "number", value: n };
  }
  if (hasType(original, "checkbox")) {
    return {
      type: "checkbox",
      value: t === "true" || t === "yes" || t === "1",
    };
  }
  if (hasType(original, "date")) return { type: "date", value: t };
  if (hasType(original, "datetime")) return { type: "datetime", value: t };
  if (hasType(original, "link")) {
    const target = t.replace(/^\[\[|\]\]$/g, "");
    return { type: "link", name: target, path: target };
  }
  if (hasType(original, "text")) return { type: "text", value: t };
  return inferValue(t);
}
