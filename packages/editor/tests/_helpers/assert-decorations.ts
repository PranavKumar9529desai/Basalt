/**
 * Decoration-report matchers — register with `expect.extend` so tests assert
 * on a `DecorationReport` (see `dump-decos.ts`) natively:
 *
 *   expect(report).toHaveLineClass(0, "cm-live-heading-1");
 *   expect(report).toHaveHide(0, 2);
 *   expect(report).toHaveAtomic(0, 2);
 *   expect(report).toHaveReplace(0, 13, "EmbedChipWidget");
 *
 * Failure output prints the full formatted report next to the offending
 * assertion. Loaded via `setup.ts` (editor vitest project setupFiles); no
 * per-test import needed.
 */
import { expect } from "vitest";
import { formatDecorationReport, type DecorationReport } from "./dump-decos";

declare module "vitest" {
  interface Assertion<T> {
    toHaveLineClass(pos: number, cls: string): void;
    toHaveLineClasses(entries: Array<[number, string]>): void;
    toHaveMark(from: number, to: number, cls: string): void;
    toHaveMarks(entries: Array<[number, number, string]>): void;
    toHaveNoMark(from: number, to: number, cls: string): void;
    /** A widget-less replace covering exactly `[from, to]`. */
    toHaveHide(from: number, to: number): void;
    /** `[from, to]` is an atomic range (cursor motion skips it). */
    toHaveAtomic(from: number, to: number): void;
    toHaveReplace(from: number, to: number, widgetName: string): void;
    toHaveNoDecorations(): void;
  }
}

/** Failure diagnostic: the full decoration report, which is itself the dump. */
const reportSuffix = (report: DecorationReport) =>
  `in decoration report:\n${formatDecorationReport(report)}`;

expect.extend({
  toHaveLineClass(report: DecorationReport, pos: number, cls: string) {
    const expected = { pos, class: cls };
    const found = report.lineClasses.some((l) => this.equals(l, expected));
    return {
      pass: found,
      message: () =>
        `expected lineClass ${this.utils.printExpected(expected)}${found ? " NOT" : ""} found ${reportSuffix(report)}`,
    };
  },

  toHaveLineClasses(
    report: DecorationReport,
    entries: Array<[number, string]>,
  ) {
    const missing = entries.find(([pos, cls]) => {
      const expected = { pos, class: cls };
      return !report.lineClasses.some((l) => this.equals(l, expected));
    });
    return {
      pass: !missing,
      message: () =>
        `expected lineClasses ${this.utils.printExpected(entries)}${missing ? ` (missing ${this.utils.printExpected({ pos: missing[0], class: missing[1] })})` : ""} found ${reportSuffix(report)}`,
    };
  },

  toHaveMark(report: DecorationReport, from: number, to: number, cls: string) {
    const expected = { from, to, class: cls };
    const found = report.marks.some((m) => this.equals(m, expected));
    return {
      pass: found,
      message: () =>
        `expected mark ${this.utils.printExpected(expected)}${found ? " NOT" : ""} found ${reportSuffix(report)}`,
    };
  },

  toHaveMarks(
    report: DecorationReport,
    entries: Array<[number, number, string]>,
  ) {
    const missing = entries.find(([from, to, cls]) => {
      const expected = { from, to, class: cls };
      return !report.marks.some((m) => this.equals(m, expected));
    });
    return {
      pass: !missing,
      message: () =>
        `expected marks ${this.utils.printExpected(entries)}${missing ? ` (missing ${this.utils.printExpected({ from: missing[0], to: missing[1], class: missing[2] })})` : ""} found ${reportSuffix(report)}`,
    };
  },

  toHaveNoMark(
    report: DecorationReport,
    from: number,
    to: number,
    cls: string,
  ) {
    const found = report.marks.some(
      (m) => m.from === from && m.to === to && m.class === cls,
    );
    return {
      pass: !found,
      message: () =>
        `expected no mark ${this.utils.printExpected({ from, to, class: cls })} but found one ${reportSuffix(report)}`,
    };
  },

  toHaveHide(report: DecorationReport, from: number, to: number) {
    const found = report.replaces.some(
      (r) => r.hidden && r.from === from && r.to === to,
    );
    return {
      pass: found,
      message: () =>
        `expected hide ${this.utils.printExpected({ from, to })}${found ? " NOT" : ""} found ${reportSuffix(report)}`,
    };
  },

  toHaveAtomic(report: DecorationReport, from: number, to: number) {
    const found = report.replaces.some(
      (r) => r.atomic && r.from === from && r.to === to,
    );
    return {
      pass: found,
      message: () =>
        `expected atomic range ${this.utils.printExpected({ from, to })}${found ? " NOT" : ""} found ${reportSuffix(report)}`,
    };
  },

  toHaveReplace(
    report: DecorationReport,
    from: number,
    to: number,
    widgetName: string,
  ) {
    const found = report.replaces.some(
      (r) => r.from === from && r.to === to && r.widget === widgetName,
    );
    return {
      pass: found,
      message: () =>
        `expected replace ${this.utils.printExpected({ from, to, widget: widgetName })}${found ? " NOT" : ""} found ${reportSuffix(report)}`,
    };
  },

  toHaveNoDecorations(report: DecorationReport) {
    const pass =
      report.lineClasses.length === 0 &&
      report.marks.length === 0 &&
      report.replaces.length === 0;
    return {
      pass,
      message: () => `expected no decorations, got ${reportSuffix(report)}`,
    };
  },
});
