/**
 * Test utility: an in-memory `DecorationCollector` that records every
 * addLineClass / addMark / addReplace call. Lets handler tests assert on the
 * exact decoration calls without building a real DecorationSet (which needs
 * `@codemirror/view`'s DOM types).
 *
 * Public via `@workspace/editor/test-utils` so any package (e.g. apps/desktop
 * feature tests) shares one implementation instead of re-stubbing the
 * collector interface inline.
 *
 * Mirrors the same interface as `DecorationCollector` from `preview/types`.
 */

export interface RecordingCollector {
  lines: { pos: number; className: string }[];
  marks: {
    from: number;
    to: number;
    className: string;
    attributes?: Record<string, string>;
  }[];
  /** Concealment ranges emitted through `addHide` (widget-less replaces). */
  hides: { from: number; to: number }[];
  replaces: {
    from: number;
    to: number;
    widget: unknown;
    block?: boolean;
    atomic?: boolean;
  }[];
  points: { pos: number; widget: unknown; block?: boolean }[];
  addLineClass(pos: number, className: string): void;
  addMark(
    from: number,
    to: number,
    className: string,
    attributes?: Record<string, string>,
  ): void;
  addHide(from: number, to: number): void;
  addReplace(
    from: number,
    to: number,
    widget: unknown,
    block?: boolean,
    atomic?: boolean,
  ): void;
  addPoint(pos: number, widget: unknown, block?: boolean): void;
  /** True if any calls were recorded. */
  get empty(): boolean;
  /** Reset all recorded entries (e.g. between phases of one test). */
  reset(): void;
}

/**
 * Generic in-memory collector that satisfies `DecorationCollector` for any
 * handler test. Widgets are captured as-is (the widget instance). Use
 * `WidgetType.equals` or check `constructor.name` to assert on them.
 */
export function makeCollector(): RecordingCollector {
  const lines: RecordingCollector["lines"] = [];
  const marks: RecordingCollector["marks"] = [];
  const hides: RecordingCollector["hides"] = [];
  const replaces: RecordingCollector["replaces"] = [];
  const points: RecordingCollector["points"] = [];

  return {
    lines,
    marks,
    hides,
    replaces,
    points,
    addLineClass(pos, className) {
      lines.push({ pos, className });
    },
    addMark(from, to, className, attributes) {
      // Attributes are only recorded when supplied, so assertions that pin
      // a bare `{from, to, className}` stay exact.
      marks.push(
        attributes ? { from, to, className, attributes } : { from, to, className },
      );
    },
    addHide(from, to) {
      hides.push({ from, to });
    },
    addReplace(from, to, widget, block = false, atomic = false) {
      replaces.push({ from, to, widget, block, atomic });
    },
    addPoint(pos, widget, block = false) {
      points.push({ pos, widget, block });
    },
    get empty() {
      return (
        lines.length === 0 &&
        marks.length === 0 &&
        hides.length === 0 &&
        replaces.length === 0 &&
        points.length === 0
      );
    },
    reset() {
      lines.length = 0;
      marks.length = 0;
      hides.length = 0;
      replaces.length = 0;
      points.length = 0;
    },
  };
}
