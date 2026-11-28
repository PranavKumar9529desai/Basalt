/**
 * Termination proof for the viewport-bounded Markdown parser (ticket #170).
 * Every assertion reads an external signal — the host's completion result and
 * the delegate's advance()/stopAt() counts — with no clock or wrapper internals.
 */
import { describe, expect, it } from "vitest";
import { ParseContext } from "@codemirror/language";
import {
  Parser,
  type Input,
  type PartialParse,
  type TreeFragment,
} from "@lezer/common";
import { observeWrapperTermination } from "../_helpers/termination-probe";
import { windowedParser } from "../../src/syntax/windowed-parser";

const DOC_LENGTH = 12_000;
const VIEWPORT = { from: 3_000, to: 9_000 };
const FRONTIER = VIEWPORT.from + 2_000; // ADR-0123 lead distance.
const ADVANCE_CAP = 2;
const HOST_ROUND_CAP = 6;

/** The r0 regression: report the clamped delegate stop, so the host restarts. */
class SpinningBoundedParse implements PartialParse {
  constructor(
    private readonly parse: PartialParse,
    private readonly limit: number,
  ) {
    parse.stopAt(limit);
  }

  get parsedPos(): number {
    return this.parse.parsedPos;
  }

  get stoppedAt(): number | null {
    return this.parse.stoppedAt;
  }

  advance() {
    return this.parse.advance();
  }

  stopAt(pos: number): void {
    const current = this.parse.stoppedAt;
    if (current !== null && pos >= current) return;
    this.parse.stopAt(Math.min(pos, this.limit));
  }
}

class SpinningWindowedParser extends Parser {
  constructor(private readonly base: Parser) {
    super();
  }

  createParse(
    input: Input,
    fragments: readonly TreeFragment[],
    ranges: readonly { from: number; to: number }[],
  ): PartialParse {
    const parse = this.base.createParse(input, fragments, ranges);
    const context = ParseContext.get();
    if (!context || context.viewport.from === 0) return parse;
    const limit = Math.min(input.length, context.viewport.from + 2_000);
    return limit < input.length
      ? new SpinningBoundedParse(parse, limit)
      : parse;
  }
}

function spinningParser(base: Parser): Parser {
  return new SpinningWindowedParser(base);
}

function options(viewport: { from: number; to: number }) {
  return { docLength: DOC_LENGTH, viewport, hostRoundCap: HOST_ROUND_CAP };
}

describe("termination-proof incremental wrapper", () => {
  it("reaches the host completion signal within a bounded advance count", () => {
    const observation = observeWrapperTermination(
      windowedParser,
      options(VIEWPORT),
    );
    expect(observation.stops).toContain(FRONTIER);
    expect(observation).toReachCompletionWithin(ADVANCE_CAP);
    expect(observation.hostRounds).toBeLessThan(HOST_ROUND_CAP);
  });

  it("resumes progress when the caller requests a full parse", () => {
    const observation = observeWrapperTermination(
      windowedParser,
      options({ from: 0, to: VIEWPORT.to }),
    );
    expect(observation.stops).not.toContain(FRONTIER);
    expect(observation.reportedStop).toBe(VIEWPORT.to);
    expect(observation).toReachCompletionWithin(ADVANCE_CAP);
  });

  it("fails a spinning variant with the unsatisfied signal in the diagnostic", () => {
    const observation = observeWrapperTermination(
      spinningParser,
      options(VIEWPORT),
    );
    expect(observation.completed).toBe(false);
    expect(observation.advances).toBeGreaterThan(ADVANCE_CAP);
    expect(() =>
      expect(observation).toReachCompletionWithin(ADVANCE_CAP),
    ).toThrow(
      /completion signal `ParseContext\.work\(\) === true \(treeLen >= upto\)` not reached/,
    );
  });
});
