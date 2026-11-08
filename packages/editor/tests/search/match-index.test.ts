import { describe, expect, it, vi } from "vitest";
import { SearchQuery } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import {
  collectMatches,
  firstMatchIndexFrom,
  indexOfMatch,
  scanMatches,
  type MatchIndex,
} from "../../src/search/match-index";

function state(doc: string): EditorState {
  return EditorState.create({ doc });
}

describe("collectMatches", () => {
  it("enumerates every occurrence in document order", () => {
    const index = collectMatches(state("alpha beta alpha"), new SearchQuery({ search: "alpha" }));
    expect(index.truncated).toBe(false);
    expect(index.ranges).toEqual([
      { from: 0, to: 5 },
      { from: 11, to: 16 },
    ]);
  });

  it("honours case, whole-word and regexp flags", () => {
    const s = state("Alpha alpha alphabet");

    const caseSensitive = collectMatches(
      s,
      new SearchQuery({ search: "alpha", caseSensitive: true }),
    );
    expect(caseSensitive.ranges).toHaveLength(2);

    const wholeWord = collectMatches(s, new SearchQuery({ search: "alpha", wholeWord: true }));
    expect(wholeWord.ranges).toHaveLength(2);

    const regexp = collectMatches(s, new SearchQuery({ search: "^\\w+", regexp: true }));
    expect(regexp.ranges).toEqual([{ from: 0, to: 5 }]);
  });

  it("reports nothing for empty or invalid queries", () => {
    const s = state("alpha");
    expect(collectMatches(s, new SearchQuery({ search: "" })).ranges).toEqual([]);
    expect(collectMatches(s, new SearchQuery({ search: "[", regexp: true })).ranges).toEqual([]);
  });

  it("stops at the match limit and flags the count as truncated", () => {
    const index = collectMatches(state("a a a a a"), new SearchQuery({ search: "a" }), 3);
    expect(index.ranges).toHaveLength(3);
    expect(index.truncated).toBe(true);
  });
});

describe("index helpers", () => {
  const ranges = [
    { from: 0, to: 5 },
    { from: 11, to: 16 },
  ];

  it("finds the match containing a selection", () => {
    expect(indexOfMatch(ranges, 11, 16)).toBe(1);
    expect(indexOfMatch(ranges, 0, 5)).toBe(0);
    expect(indexOfMatch(ranges, 6, 6)).toBe(-1);
  });

  it("wraps to the first match when the caret is past the last", () => {
    expect(firstMatchIndexFrom(ranges, 0)).toBe(0);
    expect(firstMatchIndexFrom(ranges, 3)).toBe(0);
    expect(firstMatchIndexFrom(ranges, 6)).toBe(1);
    expect(firstMatchIndexFrom(ranges, 12)).toBe(1);
    expect(firstMatchIndexFrom(ranges, 99)).toBe(0);
  });
});

describe("scanMatches", () => {
  function scan(state: EditorState, query: SearchQuery): Promise<MatchIndex> {
    return new Promise((resolve) => scanMatches(state, query, { onMatches: resolve }));
  }

  it("resolves small documents synchronously", () => {
    let result: MatchIndex | undefined;
    scanMatches(state("alpha beta alpha"), new SearchQuery({ search: "alpha" }), {
      onMatches: (index) => {
        result = index;
      },
    });
    expect(result?.ranges).toHaveLength(2);
  });

  it("finds matches on both sides of a chunk boundary on large documents", async () => {
    const needle = "needle";
    const doc = "x".repeat(39_990) + needle + "x".repeat(40_000) + needle;
    const index = await scan(state(doc), new SearchQuery({ search: needle }));
    expect(index.ranges.map((range) => range.from)).toEqual([39_990, 79_996]);
  });

  it("cancels a large-document scan before it reports", () => {
    vi.useFakeTimers();
    try {
      const doc = "x".repeat(39_990) + "needle" + "x".repeat(120_000);
      let calls = 0;
      const handle = scanMatches(state(doc), new SearchQuery({ search: "needle" }), {
        onMatches: () => {
          calls += 1;
        },
      });
      handle.cancel();
      vi.runAllTimers();
      expect(calls).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
