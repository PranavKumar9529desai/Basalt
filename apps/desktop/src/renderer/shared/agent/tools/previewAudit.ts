/**
 * Programmatic geometric audit for mounted document previews (`preview_audit`).
 *
 * Inspects rendered `DocumentPreview` / `PreviewFrame` containers across folder
 * grid cards and the search preview pane for SVG collapse, SVG viewBox clipping,
 * horizontal overflow, off-center alignment, broken media, and empty fallbacks.
 */

export type PreviewAuditScope = "cards" | "search" | "all";

export type PreviewAuditKind =
  | "svg-collapsed"
  | "svg-viewbox-clip"
  | "horizontal-overflow"
  | "off-center"
  | "broken-media"
  | "unexpected-empty";

export interface PreviewAuditIssue {
  kind: PreviewAuditKind;
  path: string;
  detail: string;
}

export interface PreviewAuditOptions {
  scope?: PreviewAuditScope;
  path?: string;
  allowEmpty?: boolean;
  maxIssues?: number;
}

export interface PreviewAuditResult {
  scope: PreviewAuditScope;
  ok: boolean;
  inspected: number;
  counts: Record<PreviewAuditKind, number>;
  issues: PreviewAuditIssue[];
}

interface PreviewTarget {
  path: string;
  root: HTMLElement;
}

const ICON_SIZE_CLASS_RE = /\bsize-(?:3|3\.5|4|5|6|8)\b/;
const CLIP_EPSILON_PX = 2;
const CENTER_EPSILON_PX = 4;

function isVisible(el: HTMLElement): boolean {
  if (el.closest('[aria-hidden="true"], [hidden]')) return false;
  const style = getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function isUiIconSvg(svg: SVGSVGElement): boolean {
  if (
    svg.closest(
      '[data-asset-badge], [data-note-preview="empty"], [data-note-preview="loading"], .cm-callout-icon, .cm-task-checkbox, .cm-fold-gutter',
    )
  ) {
    return true;
  }
  // Inside scaled markdown thumbnails, inline UI icons (not drawing embeds)
  // legitimately scale down below 24px.
  if (svg.closest("[data-scaled-preview]") && !svg.closest(".cm-embed-media")) {
    return true;
  }
  const cls = svg.getAttribute("class") ?? "";
  return (
    ICON_SIZE_CLASS_RE.test(cls) ||
    cls.includes("tabler-icon") ||
    cls.includes("lucide")
  );
}

function collectTargets(
  scope: PreviewAuditScope,
  pathFilter: string | undefined,
): PreviewTarget[] {
  const targets: PreviewTarget[] = [];

  if (scope === "cards" || scope === "all") {
    for (const card of document.querySelectorAll<HTMLElement>("[data-note-card]")) {
      const cardPath = card.getAttribute("data-note-card") ?? "";
      const previewEl =
        card.querySelector<HTMLElement>("[data-preview-frame]") ??
        card.querySelector<HTMLElement>("[data-note-preview]");
      if (previewEl && isVisible(previewEl)) {
        targets.push({ path: cardPath, root: previewEl });
      }
    }
    for (const paper of document.querySelectorAll<HTMLElement>(
      "[data-folder-card] [data-folder-paper][data-folder-preview-path]",
    )) {
      const paperPath = paper.getAttribute("data-folder-preview-path") ?? "";
      const previewEl =
        paper.querySelector<HTMLElement>("[data-preview-frame]") ??
        paper.querySelector<HTMLElement>("[data-note-preview]");
      if (previewEl && isVisible(previewEl)) {
        targets.push({ path: paperPath, root: previewEl });
      }
    }
  }

  if (scope === "search" || scope === "all") {
    const searchDialog = document
      .querySelector<HTMLElement>(
        '[role="dialog"] input[aria-controls="search-result-list"]',
      )
      ?.closest<HTMLElement>('[role="dialog"]');
    if (searchDialog) {
      const previewEl =
        searchDialog.querySelector<HTMLElement>("[data-preview-frame]") ??
        searchDialog.querySelector<HTMLElement>("[data-note-preview]") ??
        searchDialog.querySelector<HTMLElement>(".cm-editor");
      if (previewEl && isVisible(previewEl)) {
        targets.push({ path: "search-preview", root: previewEl });
      }
    }
  }

  if (!pathFilter) return targets;
  return targets.filter((t) => t.path.includes(pathFilter));
}

export function previewAudit({
  scope = "all",
  path: pathFilter,
  allowEmpty = true,
  maxIssues = 50,
}: PreviewAuditOptions = {}): PreviewAuditResult {
  const cap = Math.max(1, Math.min(200, Math.round(maxIssues)));
  const targets = collectTargets(scope, pathFilter);

  const counts: Record<PreviewAuditKind, number> = {
    "svg-collapsed": 0,
    "svg-viewbox-clip": 0,
    "horizontal-overflow": 0,
    "off-center": 0,
    "broken-media": 0,
    "unexpected-empty": 0,
  };
  const issues: PreviewAuditIssue[] = [];

  const record = (kind: PreviewAuditKind, path: string, detail: string) => {
    counts[kind] += 1;
    if (issues.length < cap) {
      issues.push({ kind, path, detail });
    }
  };

  for (const { path, root } of targets) {
    const frame =
      root.closest<HTMLElement>("[data-preview-frame]") ??
      root.querySelector<HTMLElement>("[data-preview-frame]") ??
      root;
    const frameRect = frame.getBoundingClientRect();

    if (!allowEmpty && root.matches('[data-note-preview="empty"]')) {
      record("unexpected-empty", path, "Rendered empty preview placeholder");
    }

    // 1. Check non-icon SVGs for collapse and viewBox clipping
    for (const svg of frame.querySelectorAll<SVGSVGElement>("svg")) {
      if (isUiIconSvg(svg)) continue;
      const svgRect = svg.getBoundingClientRect();
      const vb = svg.viewBox?.baseVal;
      const inScaledPreview = Boolean(svg.closest("[data-scaled-preview]"));
      const naturallyThin =
        Boolean(vb && vb.width > 0 && vb.height > 0) &&
        (vb!.width / vb!.height > 8 || vb!.height / vb!.width > 8);
      if (
        !inScaledPreview &&
        !naturallyThin &&
        frameRect.width >= 80 &&
        frameRect.height >= 80 &&
        (svgRect.width <= 24 || svgRect.height <= 24)
      ) {
        record(
          "svg-collapsed",
          path,
          `SVG ${Math.round(svgRect.width)}x${Math.round(svgRect.height)} inside ${Math.round(frameRect.width)}x${Math.round(frameRect.height)} frame`,
        );
      }

      if (vb && vb.width > 0 && vb.height > 0 && svgRect.width > 0 && svgRect.height > 0) {
        try {
          const bbox = svg.getBBox();
          const pxPerUnit = Math.min(svgRect.width / vb.width, svgRect.height / vb.height);
          const eps = pxPerUnit > 0 ? CLIP_EPSILON_PX / pxPerUnit : CLIP_EPSILON_PX;
          if (
            bbox.width > 0 &&
            bbox.height > 0 &&
            (bbox.x < vb.x - eps ||
              bbox.y < vb.y - eps ||
              bbox.x + bbox.width > vb.x + vb.width + eps ||
              bbox.y + bbox.height > vb.y + vb.height + eps)
          ) {
            record(
              "svg-viewbox-clip",
              path,
              `bbox (${Math.round(bbox.x)},${Math.round(bbox.y)} ${Math.round(bbox.width)}x${Math.round(bbox.height)}) exceeds viewBox (${Math.round(vb.x)},${Math.round(vb.y)} ${Math.round(vb.width)}x${Math.round(vb.height)})`,
            );
          }
        } catch {
          // getBBox can throw if SVG is not rendered; ignore
        }
      }
    }

    // 2. Check horizontal overflow inside markdown thumbnails & media/tables
    const cmContent = frame.querySelector<HTMLElement>(".cm-content");
    if (cmContent && cmContent.clientWidth > 0) {
      if (cmContent.scrollWidth > cmContent.clientWidth + CLIP_EPSILON_PX) {
        record(
          "horizontal-overflow",
          path,
          `.cm-content scrollWidth=${cmContent.scrollWidth} > clientWidth=${cmContent.clientWidth}`,
        );
      }
    }

    for (const child of frame.querySelectorAll<HTMLElement>(
      "img, table, pre, .cm-embed-media",
    )) {
      if (!isVisible(child)) continue;
      const rect = child.getBoundingClientRect();
      if (
        rect.left < frameRect.left - CLIP_EPSILON_PX ||
        rect.right > frameRect.right + CLIP_EPSILON_PX
      ) {
        record(
          "horizontal-overflow",
          path,
          `${child.tagName.toLowerCase()} [${Math.round(rect.left)}..${Math.round(rect.right)}] overflows frame [${Math.round(frameRect.left)}..${Math.round(frameRect.right)}]`,
        );
      }
    }

    // 3. Check centering for .cm-embed-media inside .cm-content
    if (cmContent) {
      const contentRect = cmContent.getBoundingClientRect();
      for (const media of cmContent.querySelectorAll<HTMLElement>(".cm-embed-media")) {
        if (!isVisible(media)) continue;
        const mediaRect = media.getBoundingClientRect();
        const leftGap = mediaRect.left - contentRect.left;
        const rightGap = contentRect.right - mediaRect.right;
        if (Math.abs(leftGap - rightGap) > CENTER_EPSILON_PX) {
          record(
            "off-center",
            path,
            `.cm-embed-media gaps left=${Math.round(leftGap)}px right=${Math.round(rightGap)}px`,
          );
        }
      }
    }

    // 4. Check broken images (ignore CodeMirror's src-less .cm-widgetBuffer spacers
    // and images that are still loading).
    for (const img of frame.querySelectorAll<HTMLImageElement>("img")) {
      if (img.classList.contains("cm-widgetBuffer") || !img.getAttribute("src")) {
        continue;
      }
      const rect = img.getBoundingClientRect();
      if (img.complete && (img.naturalWidth === 0 || rect.width === 0 || rect.height === 0)) {
        record(
          "broken-media",
          path,
          `img src=${img.getAttribute("src") ?? ""} naturalWidth=${img.naturalWidth} rect=${Math.round(rect.width)}x${Math.round(rect.height)}`,
        );
      }
    }
  }

  const totalIssues = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return {
    scope,
    ok: totalIssues === 0,
    inspected: targets.length,
    counts,
    issues,
  };
}
