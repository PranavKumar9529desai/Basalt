/**
 * Termination probe for wrappers of third-party incremental APIs (issue #170).
 *
 * The fake delegate counts advance() and stopAt() calls; the observation
 * records what the wrapper reported to the real CodeMirror host. The
 * `toReachCompletionWithin` matcher asserts the host's completion signal and
 * that call count. It reads no clock and no wrapper internals.
 */
import { expect } from "vitest";
import { ParseContext } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import {
  Parser,
  Tree,
  type Input,
  type PartialParse,
  type TreeFragment,
} from "@lezer/common";

export interface TerminationObservation {
  /** The host's completion signal: ParseContext.work returned true. */
  completed: boolean;
  /** advance() calls made at the delegate seam. */
  advances: number;
  /** Host work-loop rounds (a call-count bound, not a time bound). */
  hostRounds: number;
  /** Position the host asked the parse to reach. */
  upto: number;
  /** Last stoppedAt the wrapper reported to the host. */
  reportedStop: number | null;
  /** stopAt positions placed on the delegate, in call order. */
  stops: readonly number[];
}

interface HostParse {
  work(until: () => boolean, upto: number): boolean;
}

interface HostContextFactory {
  create(
    parser: Parser,
    state: EditorState,
    viewport: { from: number; to: number },
  ): HostParse;
}

// CM6 marks create/work internal. The real host loop is the signal under test,
// so the probe narrows through unknown instead of re-implementing that loop.
const hostContext = ParseContext as unknown as HostContextFactory;

interface ProbeState {
  advances: number;
  hostRounds: number;
  delegateStop: number | null;
  reportedStop: number | null;
  stops: number[];
}

/** Fake third-party delegate: each advance() finishes one incremental pass. */
class CountingParse implements PartialParse {
  constructor(
    private readonly probe: ProbeState,
    private readonly length: number,
  ) {}

  get parsedPos(): number {
    return this.length;
  }

  get stoppedAt(): number | null {
    return this.probe.delegateStop;
  }

  advance(): Tree {
    this.probe.advances++;
    return Tree.empty;
  }

  stopAt(pos: number): void {
    this.probe.delegateStop = pos;
    this.probe.stops.push(pos);
  }
}

class InstrumentedDelegateParser extends Parser {
  constructor(private readonly probe: ProbeState) {
    super();
  }

  createParse(input: Input): PartialParse {
    return new CountingParse(this.probe, input.length);
  }
}

/** Observes the stoppedAt the wrapper hands to the host, without altering it. */
class ReportingParse implements PartialParse {
  constructor(
    private readonly inner: PartialParse,
    private readonly probe: ProbeState,
  ) {}

  get parsedPos(): number {
    return this.inner.parsedPos;
  }

  get stoppedAt(): number | null {
    const stop = this.inner.stoppedAt;
    this.probe.reportedStop = stop;
    return stop;
  }

  advance(): Tree | null {
    return this.inner.advance();
  }

  stopAt(pos: number): void {
    this.inner.stopAt(pos);
  }
}

class ReportingParser extends Parser {
  constructor(
    private readonly inner: Parser,
    private readonly probe: ProbeState,
  ) {
    super();
  }

  createParse(
    input: Input,
    fragments: readonly TreeFragment[],
    ranges: readonly { from: number; to: number }[],
  ): PartialParse {
    return new ReportingParse(
      this.inner.createParse(input, fragments, ranges),
      this.probe,
    );
  }
}

/**
 * Drive a wrapper of the incremental API through the real host loop. The host
 * budget is a round count, so a wrapper that spins fails deterministically.
 */
export function observeWrapperTermination(
  wrap: (delegate: Parser) => Parser,
  options: {
    docLength: number;
    viewport: { from: number; to: number };
    hostRoundCap?: number;
  },
): TerminationObservation {
  const probe: ProbeState = {
    advances: 0,
    hostRounds: 0,
    delegateStop: null,
    reportedStop: null,
    stops: [],
  };
  const delegate = new InstrumentedDelegateParser(probe);
  const parser = new ReportingParser(wrap(delegate), probe);
  const state = EditorState.create({ doc: "x".repeat(options.docLength) });
  const context = hostContext.create(parser, state, options.viewport);
  const cap = options.hostRoundCap ?? 8;
  const completed = context.work(
    () => ++probe.hostRounds >= cap,
    options.viewport.to,
  );
  return {
    completed,
    advances: probe.advances,
    hostRounds: probe.hostRounds,
    upto: options.viewport.to,
    reportedStop: probe.reportedStop,
    stops: [...probe.stops],
  };
}

declare module "vitest" {
  interface Assertion<T> {
    toReachCompletionWithin(maxAdvances: number): void;
  }
}

const COMPLETION_SIGNAL = "ParseContext.work() === true (treeLen >= upto)";

expect.extend({
  toReachCompletionWithin(
    observation: TerminationObservation,
    maxAdvances: number,
  ) {
    const { completed, advances, reportedStop, upto } = observation;
    const pass = completed && advances <= maxAdvances;
    const detail = completed
      ? `${advances} advance() call(s), cap ${maxAdvances}`
      : `stoppedAt=${reportedStop ?? "null"} < upto=${upto} after ${advances} advance() call(s); the host restarted the parse instead of completing`;
    return {
      pass,
      message: () =>
        `completion signal \`${COMPLETION_SIGNAL}\` ${pass ? "reached" : "not reached"} with a bounded advance count: ${detail}`,
    };
  },
});
