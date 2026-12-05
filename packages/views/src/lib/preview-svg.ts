import type { PreviewAlign, PreviewSize } from "../types/preview";

export interface NormalizedPreviewSvg {
  svgHtml: string;
  intrinsicSize: PreviewSize | null;
}

const ROOT_SVG_TAG_RE = /<svg\b([^>]*?)(\s*\/)?>/i;
const VIEWBOX_RE = /\bviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const WIDTH_ATTR_RE = /(?:^|\s)width\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/i;
const HEIGHT_ATTR_RE = /(?:^|\s)height\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/i;
const STRIP_DIM_ATTRS_RE =
  /\s+(?:width|height|preserveAspectRatio)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s/>]+)/gi;
const STRIP_VIEWBOX_ATTR_RE =
  /\s+viewBox\s*=\s*(?:"[^"]*"|'[^']*'|[^\s/>]+)/gi;
const NUMERIC_PX_RE = /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/i;

function parsePositiveNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const match = NUMERIC_PX_RE.exec(raw);
  if (!match) return null;
  const value = Number.parseFloat(match[1]!);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function parseViewBoxSize(raw: string | undefined): PreviewSize | null {
  if (!raw) return null;
  const parts = raw
    .trim()
    .split(/[\s,]+/)
    .map((part) => Number.parseFloat(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }
  const width = parts[2]!;
  const height = parts[3]!;
  if (width <= 0 || height <= 0) return null;
  return { width, height };
}

/**
 * Normalizes an SVG string for display inside a `PreviewFrame`:
 * - parses `viewBox` (or synthesizes one from numeric `width`/`height`) into `intrinsicSize`
 * - strips fixed pixel `width`/`height` attributes from the root `<svg>` so CSS controls sizing
 * - sets `preserveAspectRatio` to `xMidYMid meet` (or `xMidYMin meet` when `align === "top"`)
 */
export function normalizePreviewSvg(
  svgHtml: string,
  align: PreviewAlign = "center",
): NormalizedPreviewSvg {
  const tagMatch = ROOT_SVG_TAG_RE.exec(svgHtml);
  if (!tagMatch) {
    return { svgHtml, intrinsicSize: null };
  }

  const rawAttrs = tagMatch[1] ?? "";
  const selfClosing = Boolean(tagMatch[2]);
  const viewBoxMatch = VIEWBOX_RE.exec(rawAttrs);
  const viewBoxValue = viewBoxMatch?.[1] ?? viewBoxMatch?.[2];
  let intrinsicSize = parseViewBoxSize(viewBoxValue);

  let synthesizedViewBox: string | null = null;
  let stripBrokenViewBox = false;
  if (!intrinsicSize) {
    const widthMatch = WIDTH_ATTR_RE.exec(rawAttrs);
    const heightMatch = HEIGHT_ATTR_RE.exec(rawAttrs);
    const width = parsePositiveNumber(
      widthMatch?.[1] ?? widthMatch?.[2] ?? widthMatch?.[3],
    );
    const height = parsePositiveNumber(
      heightMatch?.[1] ?? heightMatch?.[2] ?? heightMatch?.[3],
    );
    if (width !== null && height !== null) {
      intrinsicSize = { width, height };
      synthesizedViewBox = `0 0 ${width} ${height}`;
      stripBrokenViewBox = Boolean(viewBoxMatch);
    }
  }

  // Strip fixed width/height/preserveAspectRatio (and broken viewBox if
  // replaced) from the root <svg> tag while leaving inner elements intact.
  let strippedAttrs = ` ${rawAttrs}`.replace(STRIP_DIM_ATTRS_RE, "");
  if (stripBrokenViewBox) {
    strippedAttrs = strippedAttrs.replace(STRIP_VIEWBOX_ATTR_RE, "");
  }
  strippedAttrs = strippedAttrs.trim();
  const preserveAspectRatio = align === "top" ? "xMidYMin meet" : "xMidYMid meet";

  const extraAttrs = [
    synthesizedViewBox ? `viewBox="${synthesizedViewBox}"` : "",
    `preserveAspectRatio="${preserveAspectRatio}"`,
  ]
    .filter(Boolean)
    .join(" ");

  const closing = selfClosing ? " />" : ">";
  const nextTag = strippedAttrs
    ? `<svg ${strippedAttrs} ${extraAttrs}${closing}`
    : `<svg ${extraAttrs}${closing}`;

  const normalized =
    svgHtml.slice(0, tagMatch.index) +
    nextTag +
    svgHtml.slice(tagMatch.index + tagMatch[0].length);

  return {
    svgHtml: normalized,
    intrinsicSize,
  };
}
