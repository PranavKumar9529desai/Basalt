/**
 * Live CodeMirror DOM integrity audit (`editor_dom_audit`).
 */
import { lens } from "@workspace/editor/lens";
import { livePreviewField } from "@workspace/editor/live-preview";
import { inspectPreview } from "@workspace/editor/preview-inspect";
import { requireView } from "./preview";

const MAX_CHECKED_LINES = 80;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function editorDomAudit(args: {
  path?: string;
  maxDrifted?: number;
}): unknown {
  const maxDrifted = Math.max(
    1,
    Math.min(50, Math.trunc(args.maxDrifted ?? 15)),
  );
  const { path, view } = requireView("editor_dom_audit", args.path);

  const docView = lens.docView(view);
  const tileCounts = {
    total: docView.nodes.length,
    widgets: docView.nodes.filter((n) => n.kind === "Widget").length,
    truncated: docView.truncated,
  };

  const lineEls = Array.from(
    view.contentDOM.querySelectorAll<HTMLElement>(".cm-line"),
  ).slice(0, MAX_CHECKED_LINES);
  const drifted: Array<{
    line: number;
    estimatedPx: number;
    domPx: number;
    driftPx: number;
  }> = [];
  let checked = 0;
  let maxDriftPx = 0;
  let totalDrifted = 0;

  for (const lineEl of lineEls) {
    let pos: number;
    try {
      pos = view.posAtDOM(lineEl);
    } catch {
      continue;
    }
    const docLine = view.state.doc.lineAt(
      Math.max(0, Math.min(view.state.doc.length, pos)),
    );
    const block = view.lineBlockAt(docLine.from);
    const domHeight = lineEl.getBoundingClientRect().height;
    if (domHeight <= 0) continue;
    checked += 1;
    const drift = Math.abs(block.height - domHeight);
    if (drift > maxDriftPx) maxDriftPx = drift;
    if (drift > 2) {
      totalDrifted += 1;
      if (drifted.length < maxDrifted) {
        drifted.push({
          line: docLine.number,
          estimatedPx: round1(block.height),
          domPx: round1(domHeight),
          driftPx: round1(drift),
        });
      }
    }
  }

  const focusTraps: Array<{ tag: string; tabIndex: number; className: string }> =
    [];
  for (const el of view.contentDOM.querySelectorAll<HTMLElement>("[tabindex]")) {
    if (el.tabIndex < 0) continue;
    if (el.closest('[contenteditable="false"]')) continue;
    focusTraps.push({
      tag: el.tagName.toLowerCase(),
      tabIndex: el.tabIndex,
      className: (el.className || "").toString().slice(0, 48),
    });
  }

  let zeroSizeWidgets = 0;
  for (const el of view.contentDOM.querySelectorAll<HTMLElement>(
    ".cm-widget, [data-widget]",
  )) {
    if (el.classList.contains("cm-widgetBuffer")) continue;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) {
      zeroSizeWidgets += 1;
    }
  }

  const scrollOverflowRaw = Math.max(
    0,
    Math.round(view.scrollDOM.scrollWidth - view.scrollDOM.clientWidth),
  );
  const scrollOverflowX = getComputedStyle(view.scrollDOM).overflowX;
  const scrollOverflowPx =
    scrollOverflowX === "hidden" ? 0 : scrollOverflowRaw;

  const build = view.state.field(livePreviewField, false);
  const previewOverlaps = build
    ? inspectPreview(view.state, build, {
        view,
        domFocus: view.hasFocus,
        limit: 20,
      }).overlaps.length
    : 0;

  const snap = lens.snapshot(view);
  const leakedSpecs = snap.attached
    ? snap.specSummary
        .filter((s) => s.domBalance !== 0)
        .map((s) => ({
          specId: s.specId,
          domBalance: s.domBalance,
          constructs: s.constructs,
          destroys: s.destroys,
        }))
    : [];

  const ok =
    view.contentDOM.isContentEditable &&
    totalDrifted === 0 &&
    focusTraps.length === 0 &&
    scrollOverflowPx <= 2 &&
    previewOverlaps === 0 &&
    leakedSpecs.length === 0;

  return {
    path,
    ok,
    contentEditable: view.contentDOM.isContentEditable,
    docLines: view.state.doc.lines,
    visibleLines: lineEls.length,
    tiles: tileCounts,
    heightDrift: {
      checked,
      totalDrifted,
      maxDriftPx: round1(maxDriftPx),
      drifted,
    },
    focusTraps,
    zeroSizeWidgets,
    scrollOverflowPx,
    previewOverlaps,
    lensBalance: {
      attached: snap.attached,
      leakedSpecs,
    },
  };
}
