import { describe, expect, it } from "vitest";
import {
  frontmatterBounds,
  hasFrontmatterOpener,
  hasLeadingFrontmatter,
  splitLeadingFrontmatter,
  strictFenceLine,
  type FrontmatterBounds,
} from "../../src/pure/frontmatter";

interface AcceptedCase {
  name: string;
  text: string;
  bounds: FrontmatterBounds;
  yaml: string;
  closer: string;
  body: string;
  block: string;
}

interface RejectedCase {
  name: string;
  text: string;
  bounds: null;
}

type BoundsCase = AcceptedCase | RejectedCase;

const longYaml = Array.from(
  { length: 205 },
  (_, i) => `key${i}: value`,
).join("\n");
const longOpenEnd = 4;
const longCloseStart = longOpenEnd + longYaml.length + 1;
const longBodyStart = longCloseStart + 4;

const cases: BoundsCase[] = [
  {
    name: "ordinary LF",
    text: "---\na: b\n---\nbody\n",
    bounds: { openEnd: 4, closeStart: 9, bodyStart: 13 },
    yaml: "a: b\n",
    closer: "---\n",
    body: "body\n",
    block: "---\na: b\n---",
  },
  {
    name: "CRLF",
    text: "---\r\na: b\r\n---\r\nbody\r\n",
    bounds: { openEnd: 5, closeStart: 11, bodyStart: 16 },
    yaml: "a: b\r\n",
    closer: "---\r\n",
    body: "body\r\n",
    block: "---\r\na: b\r\n---",
  },
  {
    name: "BOM before LF opener",
    text: "\uFEFF---\na: b\n---\nbody\n",
    bounds: { openEnd: 5, closeStart: 10, bodyStart: 14 },
    yaml: "a: b\n",
    closer: "---\n",
    body: "body\n",
    block: "\uFEFF---\na: b\n---",
  },
  {
    name: "BOM before CRLF opener",
    text: "\uFEFF---\r\na: b\r\n---\r\nbody\r\n",
    bounds: { openEnd: 6, closeStart: 12, bodyStart: 17 },
    yaml: "a: b\r\n",
    closer: "---\r\n",
    body: "body\r\n",
    block: "\uFEFF---\r\na: b\r\n---",
  },
  {
    name: "dot closer",
    text: "---\na: b\n...\nbody\n",
    bounds: { openEnd: 4, closeStart: 9, bodyStart: 13 },
    yaml: "a: b\n",
    closer: "...\n",
    body: "body\n",
    block: "---\na: b\n...",
  },
  {
    name: "empty YAML block",
    text: "---\n---\nbody\n",
    bounds: { openEnd: 4, closeStart: 4, bodyStart: 8 },
    yaml: "",
    closer: "---\n",
    body: "body\n",
    block: "---\n---",
  },
  {
    name: "inline --- inside a YAML value",
    text: "---\ntitle: '---'\n---\nbody\n",
    bounds: { openEnd: 4, closeStart: 17, bodyStart: 21 },
    yaml: "title: '---'\n",
    closer: "---\n",
    body: "body\n",
    block: "---\ntitle: '---'\n---",
  },
  {
    name: "non-BMP YAML uses UTF-16 offsets",
    text: "---\ntitle: \u{1F600}\n---\nbody\n",
    bounds: { openEnd: 4, closeStart: 14, bodyStart: 18 },
    yaml: "title: \u{1F600}\n",
    closer: "---\n",
    body: "body\n",
    block: "---\ntitle: \u{1F600}\n---",
  },
  {
    name: "205-line YAML block",
    text: `---\n${longYaml}\n---\nbody\n`,
    bounds: {
      openEnd: longOpenEnd,
      closeStart: longCloseStart,
      bodyStart: longBodyStart,
    },
    yaml: `${longYaml}\n`,
    closer: "---\n",
    body: "body\n",
    block: `---\n${longYaml}\n---`,
  },
  { name: "trailing space on opener", text: "--- \na: b\n---\nbody\n", bounds: null },
  { name: "trailing space on closer", text: "---\na: b\n--- \nbody\n", bounds: null },
  { name: "leading space on opener", text: " ---\na: b\n---\nbody\n", bounds: null },
  { name: "four dashes as opener", text: "----\na: b\n---\nbody\n", bounds: null },
  { name: "four dashes as closer", text: "---\na: b\n----\nbody\n", bounds: null },
  { name: "leading blank line", text: "\n---\na: b\n---\nbody\n", bounds: null },
  { name: "unclosed block", text: "---\na: b\nbody\n", bounds: null },
  { name: "closer at EOF", text: "---\na: b\n---", bounds: null },
  { name: "double BOM", text: "\uFEFF\uFEFF---\na: b\n---\nbody\n", bounds: null },
  {
    name: "inline --- with no later fence",
    text: "---\ntitle: '---'\nbody\n",
    bounds: null,
  },
  { name: "empty input", text: "", bounds: null },
  { name: "no frontmatter", text: "just a note\nwith body\n", bounds: null },
];

describe("strict frontmatter bounds parity with basalt-types", () => {
  for (const testCase of cases) {
    it(testCase.name, () => {
      expect(frontmatterBounds(testCase.text)).toEqual(testCase.bounds);
      expect(hasLeadingFrontmatter(testCase.text)).toBe(
        testCase.bounds !== null,
      );
      const split = splitLeadingFrontmatter(testCase.text);
      expect(split.body).toBe(testCase.bounds ? testCase.body : testCase.text);
      expect(split.frontmatter).toBe(testCase.bounds ? testCase.block : null);
      if (testCase.bounds) {
        expect(
          testCase.text.slice(
            testCase.bounds.openEnd,
            testCase.bounds.closeStart,
          ),
        ).toBe(testCase.yaml);
        expect(
          testCase.text.slice(
            testCase.bounds.closeStart,
            testCase.bounds.bodyStart,
          ),
        ).toBe(testCase.closer);
        expect(testCase.text.slice(0, testCase.bounds.closeStart + 3)).toBe(
          testCase.block,
        );
      }
    });
  }
});

describe("strict opener and fence helpers", () => {
  const openerCases = [
    ["---\nbody", true],
    ["---\r\nbody", true],
    ["\uFEFF---\nbody", true],
    ["--- \nbody", false],
    [" ---\nbody", false],
    ["----\nbody", false],
    ["\n---\nbody", false],
    ["---", false],
    ["\uFEFF\uFEFF---\nbody", false],
  ] as const;
  for (const [text, expected] of openerCases) {
    it(`opener ${JSON.stringify(text)}`, () => {
      expect(hasFrontmatterOpener(text)).toBe(expected);
    });
  }

  const fenceCases = [
    ["---", true],
    ["...", true],
    ["--- ", false],
    [" ---", false],
    ["----", false],
    ["---\r", false],
  ] as const;
  for (const [line, expected] of fenceCases) {
    it(`fence ${JSON.stringify(line)}`, () => {
      expect(strictFenceLine(line)).toBe(expected);
    });
  }
});
