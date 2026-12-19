import { useMemo, type ReactNode } from "react";
import {
  highlightRuns,
  resolveHighlightHits,
  type HighlightRun,
} from "./highlight";

/**
 * Emphasizes the fuzzy-matched characters of `query` inside `text`.
 *
 * Matched runs carry the shared `.sat-match` role, so one CSS edit restyles
 * every consumer. `markClassName` adds a per-caller override.
 *
 * By default matching is a greedy left-to-right subsequence, case-insensitive.
 * A contiguous substring match renders the identical single span a plain
 * `indexOf` highlight would; non-contiguous fuzzy matches still get
 * per-character emphasis, so every matched row stays annotated. When `indices`
 * are provided (nucleo's optimal Smith-Waterman alignment from `search_files`),
 * they supersede the subsequence fallback — the highlight then shows exactly
 * what the scorer matched.
 */
export interface HighlightedTextProps {
  text: string;
  /** Characters to emphasize. Empty/whitespace → plain text. */
  query?: string;
  /**
   * Optimal-alignment match positions (UTF-8 byte offsets into `text`,
   * ascending + unique). When present, used verbatim instead of the greedy
   * subsequence of `query`.
   */
  indices?: readonly number[];
  indexUnit?: "utf8" | "utf16";
  /** Extra classes for matched runs; the default bold stays. */
  markClassName?: string;
}

export function HighlightedText({
  text,
  query,
  indices,
  indexUnit = "utf8",
  markClassName,
}: HighlightedTextProps) {
  const hits = useMemo(
    () => resolveHighlightHits({ text, query, indices, indexUnit }),
    [text, query, indices, indexUnit],
  );

  if (!hits) return <span>{text}</span>;

  return <span>{renderRuns(text, hits, markClassName)}</span>;
}

function renderRuns(
  text: string,
  hits: readonly number[] | null,
  markClassName: string | undefined,
): ReactNode[] {
  return highlightRuns(text, hits).map((run, index) =>
    run.hit ? (
      <span
        key={index}
        className={["sat-match", markClassName].filter(Boolean).join(" ")}
      >
        {run.text}
      </span>
    ) : (
      <RunText key={index} run={run} />
    ),
  ) as ReactNode[];
}

function RunText({ run }: { run: HighlightRun }) {
  return <>{run.text}</>;
}
