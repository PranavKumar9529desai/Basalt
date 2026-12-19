import {
  highlightRuns,
  resolveHighlightHits,
  type HighlightSource,
} from "../palette-shell/highlight";

export interface HighlightedTextDomOptions extends HighlightSource {
  markClassName?: string;
}

/** Builds the same `<span>` + `.sat-match` run markup as HighlightedText. */
export function createHighlightedTextElement(
  options: HighlightedTextDomOptions,
): HTMLSpanElement {
  const span = document.createElement("span");
  const hits = resolveHighlightHits(options);
  if (!hits) {
    span.textContent = options.text;
    return span;
  }
  const markClass = ["sat-match", options.markClassName]
    .filter(Boolean)
    .join(" ");
  for (const run of highlightRuns(options.text, hits)) {
    if (run.hit) {
      const mark = document.createElement("span");
      mark.className = markClass;
      mark.textContent = run.text;
      span.appendChild(mark);
    } else {
      span.appendChild(document.createTextNode(run.text));
    }
  }
  return span;
}

/** Creates the outer span for a text node (even when no runs highlight). */
export function createTextSpan(
  text: string,
  options: Omit<HighlightedTextDomOptions, "text"> = {},
): HTMLSpanElement {
  return createHighlightedTextElement({ ...options, text });
}
