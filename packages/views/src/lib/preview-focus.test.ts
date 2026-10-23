import { describe, expect, it } from "vitest";
import { pickFocus, type FocusCandidate } from "./preview-focus";

const candidates: FocusCandidate[] = [
  { id: "a", fields: ["Signup", "signup@example.com"] },
  { id: "b", fields: ["Sign up flow"] },
  { id: "c", fields: ["Home"] },
];

describe("pickFocus", () => {
  it("prefers an exact field match over a substring", () => {
    expect(pickFocus(candidates, { matchText: "Home" })).toBe("c");
    expect(pickFocus(candidates, { matchText: "Signup" })).toBe("a");
  });

  it("falls back to a substring match", () => {
    expect(pickFocus(candidates, { matchText: "up flow" })).toBe("b");
  });

  it("prefers the matched line over the typed query", () => {
    expect(pickFocus(candidates, { matchText: "Home", query: "Signup" })).toBe(
      "c",
    );
  });

  it("uses the query when the matched line is clamped or prefixed", () => {
    expect(pickFocus(candidates, { matchText: "", query: "signup" })).toBe("a");
  });

  it("returns the first candidate when there is nothing to match", () => {
    expect(pickFocus(candidates, {})).toBe("a");
  });

  it("matches a clamped snippet that the index truncated", () => {
    const long: FocusCandidate[] = [
      { id: "long", fields: ["Sign up flow and then something much longer"] },
    ];
    // The index clamps the preview line and appends an ellipsis.
    expect(
      pickFocus(long, { matchText: "Sign up flow and then som..." }),
    ).toBe("long");
    expect(pickFocus(candidates, { matchText: "Signup..." })).toBe("a");
  });

  it("returns null instead of guessing when a hit matches nothing", () => {
    expect(pickFocus(candidates, { matchText: "unrelated line" })).toBeNull();
  });

  it("returns null for an empty surface", () => {
    expect(pickFocus([], { matchText: "anything" })).toBeNull();
  });
});
