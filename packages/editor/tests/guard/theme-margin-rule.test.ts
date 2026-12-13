import { describe, expect, it } from "vitest";
// Plain-JS oxlint plugin (repo root, no type surface). Its two decision points
// are tested here: margins must fail the build before a caret-desync bug ships
// (CONVENTIONS §2.6).
// @ts-expect-error — the plugin module has no declaration file.
import { cssVerticalMargins, isInnerMarginSelector, verticalMarginTokens } from "../../../../oxlint-plugins/basalt-architecture.mjs";

describe("verticalMarginTokens", () => {
  it("reads the vertical sides of a shorthand", () => {
    expect(verticalMarginTokens("margin", "0")).toEqual(["0"]);
    expect(verticalMarginTokens("margin", "1em 0")).toEqual(["1em"]);
    expect(verticalMarginTokens("margin", "0 0 8px 0")).toEqual(["0", "8px"]);
    expect(verticalMarginTokens("margin", "8px auto 0 auto")).toEqual([
      "8px",
      "0",
    ]);
    expect(verticalMarginTokens("margin", "0 0 6px")).toEqual(["0", "6px"]);
  });

  it("treats every marginBlock* property as vertical", () => {
    expect(verticalMarginTokens("marginBlock", "8px 0")).toEqual(["8px", "0"]);
    expect(verticalMarginTokens("marginTop", "8px")).toEqual(["8px"]);
    expect(verticalMarginTokens("marginBottom", "0")).toEqual(["0"]);
  });

  it("skips values it cannot evaluate", () => {
    expect(verticalMarginTokens("margin", "var(--gap) 0")).toBeNull();
    expect(verticalMarginTokens("margin", "calc(1em - 2px) 0")).toBeNull();
    expect(verticalMarginTokens("margin", 8)).toEqual([8]);
    expect(verticalMarginTokens("margin", undefined)).toBeNull();
  });
});

describe("isInnerMarginSelector", () => {
  it("allows only selectors that are known to sit inside a measured box", () => {
    expect(isInnerMarginSelector(".cm-dql-table-container")).toBe(true);
    expect(
      isInnerMarginSelector(".cm-table-block table.cm-table-rendered"),
    ).toBe(true);
  });

  it("allows a rendered callout body, but not a callout root by prefix", () => {
    expect(isInnerMarginSelector(".callout-content")).toBe(true);
    expect(isInnerMarginSelector(".callout-content p:first-child")).toBe(true);
    // A hyphen is a word boundary — this must NOT be exempt.
    expect(isInnerMarginSelector(".callout-content-chrome")).toBe(false);
  });

  it("does not let one allowlisted group exempt its neighbours", () => {
    expect(isInnerMarginSelector(".callout-content, .cm-root")).toBe(false);
    expect(isInnerMarginSelector(".cm-root, .callout-content")).toBe(false);
  });

  it("rejects unlisted root selectors", () => {
    expect(isInnerMarginSelector(".cm-callout")).toBe(false);
    expect(isInnerMarginSelector(".cm-plugin-block")).toBe(false);
    expect(isInnerMarginSelector(".cm-line")).toBe(false);
    expect(isInnerMarginSelector(".cm-block-widget-error")).toBe(false);
  });

  it("allows rendered prose but not an unscoped or widget root", () => {
    expect(isInnerMarginSelector(".sat-prose pre")).toBe(true);
    expect(isInnerMarginSelector(":where(.sat-prose) :where(h1)")).toBe(true);
    // A hyphen is not a scope separator: this is a different class.
    expect(isInnerMarginSelector(".sat-prose-chrome")).toBe(false);
    expect(isInnerMarginSelector(".cm-code-card pre")).toBe(false);
  });
});

describe("cssVerticalMargins", () => {
  it("finds nonzero vertical margins in a plain CSS string", () => {
    expect(
      cssVerticalMargins(".cm-my-root { margin: 0.9em 0; padding: 1em; }"),
    ).toEqual([{ selector: ".cm-my-root", key: "margin", value: "0.9em 0" }]);
    expect(
      cssVerticalMargins(".a, .b { marginBottom: 4px }"),
    ).toEqual([
      { selector: ".a, .b", key: "marginBottom", value: "4px" },
    ]);
  });

  it("ignores zero, horizontal-only and dynamic values", () => {
    expect(cssVerticalMargins(".root { margin: 0 }")).toEqual([]);
    expect(cssVerticalMargins(".root { margin: 0 1em }")).toEqual([]);
    expect(cssVerticalMargins(".root { margin-top: var(--gap) }")).toEqual([]);
  });
});
