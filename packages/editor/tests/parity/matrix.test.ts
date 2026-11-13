import { describe, expect, it } from "vitest";
import { basaltSyntaxManifests } from "../../src/syntax/registry";
import { MATRIX, type MatrixCase } from "./matrix";
import { renderIn, type ContainerId } from "./harness";

/**
 * Container parity: every construct must render the same way in every
 * container that can host it (body, reading, heading, list, blockquote,
 * callout, nested callout, table cell, table header). `unhandled` must stay
 * empty — the static renderer reports any node it had no case for.
 */

/** Document-start-only nodes are covered by their own parser tests. */
const DOCUMENT_ONLY_NODES = new Set(["YAMLFrontMatter"]);

function assertCase(testCase: MatrixCase) {
  for (const [container, expected] of Object.entries(testCase.expect) as [
    ContainerId,
    string,
  ][]) {
    if (expected === "n/a") continue;

    const rendered = renderIn(container, testCase.markdown);
    try {
      if (expected === "raw") {
        expect(
          rendered.el.textContent,
          `${testCase.id} in ${container}: source must stay literal`,
        ).toContain(testCase.markdown);
      } else {
        expect(
          rendered.el.querySelector(expected),
          `${testCase.id} in ${container}: missing ${expected}`,
        ).not.toBeNull();
      }
      expect(
        [...rendered.unhandled],
        `${testCase.id} in ${container}: unhandled inline nodes`,
      ).toEqual([]);
    } finally {
      rendered.destroy();
    }
  }
}

describe("markdown container parity", () => {
  it.each(MATRIX)("$id", (testCase) => {
    assertCase(testCase);
  });

  it("pins the nested-blockquote table parser gap", () => {
    // Lezer's Table parser does not see the delimiter row through two levels
    // of blockquote markers, so the construct stays a paragraph there. When
    // the parser gains support this test fails and the matrix row flips from
    // "n/a" to the table selector.
    const rendered = renderIn(
      "callout-nested",
      "| a | b |\n|---|---|\n| 1 | 2 |",
    );
    try {
      expect(rendered.el.querySelector("table.cm-table-rendered")).toBeNull();
    } finally {
      rendered.destroy();
    }
  });

  it("covers every grammar node declared by a syntax manifest", () => {
    const covered = new Set(MATRIX.flatMap((testCase) => testCase.nodes));
    const missing: string[] = [];
    for (const manifest of basaltSyntaxManifests) {
      for (const node of manifest.nodeNames) {
        if (DOCUMENT_ONLY_NODES.has(node) || covered.has(node)) continue;
        missing.push(`${manifest.id}:${node}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
