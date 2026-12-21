import { describe, expect, it } from "vitest";

import {
  bodyWithoutMarkers,
  blockMarkerLength,
  buildListMarker,
  indentColumnsOf,
  parseListLine,
  splitQuotePrefix,
  stripBlockMarkers,
} from "../../src/input/block-markers";
import { TASK_SIGNIFIER_SCHEMA } from "../../src/input/task-signifier-schema";

const TASK_CHARS = TASK_SIGNIFIER_SCHEMA.statuses.flatMap((row) => row.chars);

const representativeLines = [
  "",
  "plain text",
  "- bullet",
  "- [x] task",
  "12) ordered",
  "> - [ ] quoted task",
  ">   - nested indent",
  "  > > \t* star",
  "---",
  "- [x]no-space-after-checkbox",
  "\t- tabbed",
];

describe("parseListLine invariants", () => {
  it.each(representativeLines)(
    "keeps offsets and slices consistent for %j",
    (line) => {
      const parsed = parseListLine(line);
      expect(parsed.raw).toBe(line);
      expect(parsed.prefix).toBe(parsed.quotePrefix + parsed.indent);
      expect(parsed.prefixLength).toBe(parsed.prefix.length);
      expect(parsed.markerFrom).toBe(parsed.prefixLength);
      expect(parsed.contentFrom).toBe(parsed.markerTo);
      expect(parsed.markerTo).toBe(
        parsed.markerFrom + parsed.markerText.length + parsed.taskToken.length,
      );
      expect(parsed.content).toBe(line.slice(parsed.contentFrom));
      expect(parsed.isEmptyContent).toBe(parsed.content.trim().length === 0);
      expect(parsed.isList).toBe(parsed.markerKind !== "none");
      expect(parsed.isTask).toBe(parsed.taskChar !== null);
      expect(parsed.quoteDepth).toBe(
        [...parsed.quotePrefix].filter((char) => char === ">").length,
      );
    },
  );
});

describe("parseListLine non-list lines", () => {
  it("parses an empty line", () => {
    const parsed = parseListLine("");
    expect(parsed).toMatchObject({
      quotePrefix: "",
      quoteDepth: 0,
      indent: "",
      indentColumns: 0,
      prefix: "",
      prefixLength: 0,
      markerKind: "none",
      bulletChar: null,
      orderedNumber: null,
      orderedDelimiter: null,
      markerText: "",
      taskChar: null,
      taskToken: "",
      markerFrom: 0,
      markerTo: 0,
      contentFrom: 0,
      content: "",
      isEmptyContent: true,
      isThematicBreak: false,
      isList: false,
      isTask: false,
    });
  });

  it("keeps plain text as content", () => {
    const parsed = parseListLine("plain text");
    expect(parsed.markerKind).toBe("none");
    expect(parsed.content).toBe("plain text");
    expect(parsed.isEmptyContent).toBe(false);
  });

  it("treats whitespace-only lines as an empty indented content", () => {
    const parsed = parseListLine("   ");
    expect(parsed.indent).toBe("   ");
    expect(parsed.indentColumns).toBe(3);
    expect(parsed.prefix).toBe("   ");
    expect(parsed.markerKind).toBe("none");
    expect(parsed.content).toBe("");
    expect(parsed.isEmptyContent).toBe(true);
  });

  it("does not treat a heading as a list marker", () => {
    const parsed = parseListLine("## heading");
    expect(parsed.markerKind).toBe("none");
    expect(parsed.content).toBe("## heading");
  });

  it("does not treat a bare checkbox as a list", () => {
    const parsed = parseListLine("[ ] no marker");
    expect(parsed.markerKind).toBe("none");
    expect(parsed.isTask).toBe(false);
    expect(parsed.content).toBe("[ ] no marker");
  });
});

describe("parseListLine bullets", () => {
  it.each(["-", "*", "+"] as const)("parses %s bullets", (char) => {
    const parsed = parseListLine(`${char} item`);
    expect(parsed.markerKind).toBe("bullet");
    expect(parsed.bulletChar).toBe(char);
    expect(parsed.markerText).toBe(`${char} `);
    expect(parsed.orderedNumber).toBeNull();
    expect(parsed.orderedDelimiter).toBeNull();
    expect(parsed.taskChar).toBeNull();
    expect(parsed.taskToken).toBe("");
    expect(parsed.content).toBe("item");
    expect(parsed.isList).toBe(true);
    expect(parsed.isTask).toBe(false);
  });

  it("accepts a tab after the bullet", () => {
    const parsed = parseListLine("-\titem");
    expect(parsed.markerKind).toBe("bullet");
    expect(parsed.markerText).toBe("-\t");
    expect(parsed.content).toBe("item");
  });

  it("keeps every space after the bullet in the marker", () => {
    const parsed = parseListLine("-   item");
    expect(parsed.markerText).toBe("-   ");
    expect(parsed.markerTo).toBe(4);
    expect(parsed.content).toBe("item");
  });

  it("rejects a bullet without trailing whitespace", () => {
    for (const line of ["-foo", "*foo", "+foo", "-"]) {
      const parsed = parseListLine(line);
      expect(parsed.markerKind).toBe("none");
      expect(parsed.isList).toBe(false);
      expect(parsed.content).toBe(line);
    }
  });

  it("parses an empty bullet item", () => {
    const parsed = parseListLine("- ");
    expect(parsed.markerKind).toBe("bullet");
    expect(parsed.content).toBe("");
    expect(parsed.isEmptyContent).toBe(true);
  });

  it("separates indent from the marker", () => {
    const parsed = parseListLine("  - item");
    expect(parsed.indent).toBe("  ");
    expect(parsed.indentColumns).toBe(2);
    expect(parsed.prefix).toBe("  ");
    expect(parsed.markerFrom).toBe(2);
    expect(parsed.markerTo).toBe(4);
    expect(parsed.contentFrom).toBe(4);
    expect(parsed.content).toBe("item");
  });

  it("counts tab indent at the requested tab size", () => {
    expect(parseListLine("\t- item").indentColumns).toBe(4);
    expect(parseListLine("\t- item", 2).indentColumns).toBe(2);
  });
});

describe("parseListLine ordered markers", () => {
  it("parses dot and paren delimiters", () => {
    const dot = parseListLine("1. item");
    expect(dot.markerKind).toBe("ordered");
    expect(dot.orderedNumber).toBe(1);
    expect(dot.orderedDelimiter).toBe(".");
    expect(dot.markerText).toBe("1. ");
    expect(dot.bulletChar).toBeNull();
    expect(dot.content).toBe("item");

    const paren = parseListLine("12) item");
    expect(paren.orderedNumber).toBe(12);
    expect(paren.orderedDelimiter).toBe(")");
    expect(paren.markerText).toBe("12) ");
    expect(paren.content).toBe("item");
  });

  it("accepts up to nine digits", () => {
    expect(parseListLine("123456789. x").orderedNumber).toBe(123456789);
    expect(parseListLine("1234567890. x").markerKind).toBe("none");
  });

  it("rejects non-marker numeric tokens", () => {
    for (const line of ["4.5 x", "1.foo", "1)", "1.", "1234567890) x"]) {
      const parsed = parseListLine(line);
      expect(parsed.markerKind).toBe("none");
      expect(parsed.isList).toBe(false);
      expect(parsed.content).toBe(line);
    }
  });

  it("parses an empty ordered item", () => {
    const parsed = parseListLine("1. ");
    expect(parsed.markerKind).toBe("ordered");
    expect(parsed.content).toBe("");
    expect(parsed.isEmptyContent).toBe(true);
  });
});

describe("parseListLine tasks", () => {
  it.each(TASK_CHARS)(
    "reads schema status %j on bullet and ordered markers",
    (char) => {
      const bullet = parseListLine(`- [${char}] item`);
      expect(bullet.taskChar).toBe(char);
      expect(bullet.taskToken).toBe(`[${char}] `);
      expect(bullet.markerText).toBe("- ");
      expect(bullet.isTask).toBe(true);
      expect(bullet.markerTo).toBe(6);
      expect(bullet.content).toBe("item");

      const ordered = parseListLine(`2) [${char}] item`);
      expect(ordered.orderedNumber).toBe(2);
      expect(ordered.orderedDelimiter).toBe(")");
      expect(ordered.taskChar).toBe(char);
      expect(ordered.taskToken).toBe(`[${char}] `);
      expect(ordered.markerText).toBe("2) ");
      expect(ordered.markerTo).toBe(7);
      expect(ordered.content).toBe("item");
    },
  );

  it("accepts every schema char through the shared token table", () => {
    expect(TASK_CHARS).toEqual([" ", "/", "?", "x", "X", "-"]);
  });

  it("requires whitespace after the checkbox", () => {
    const parsed = parseListLine("- [x]no-space");
    expect(parsed.markerKind).toBe("bullet");
    expect(parsed.taskChar).toBeNull();
    expect(parsed.taskToken).toBe("");
    expect(parsed.isTask).toBe(false);
    expect(parsed.markerTo).toBe(2);
    expect(parsed.content).toBe("[x]no-space");
  });

  it("rejects a checkbox character outside the schema", () => {
    const parsed = parseListLine("- [%] item");
    expect(parsed.markerKind).toBe("bullet");
    expect(parsed.taskChar).toBeNull();
    expect(parsed.content).toBe("[%] item");
  });

  it("accepts a tab after the checkbox", () => {
    const parsed = parseListLine("- [ ]\titem");
    expect(parsed.taskChar).toBe(" ");
    expect(parsed.taskToken).toBe("[ ]\t");
    expect(parsed.content).toBe("item");
  });

  it("parses an empty task item", () => {
    const parsed = parseListLine("- [ ] ");
    expect(parsed.isTask).toBe(true);
    expect(parsed.content).toBe("");
    expect(parsed.isEmptyContent).toBe(true);
  });
});

describe("parseListLine blockquotes", () => {
  it("parses a quoted task", () => {
    const parsed = parseListLine("> - [ ] a");
    expect(parsed.quotePrefix).toBe("> ");
    expect(parsed.quoteDepth).toBe(1);
    expect(parsed.indent).toBe("");
    expect(parsed.prefix).toBe("> ");
    expect(parsed.markerKind).toBe("bullet");
    expect(parsed.taskChar).toBe(" ");
    expect(parsed.markerFrom).toBe(2);
    expect(parsed.markerTo).toBe(8);
    expect(parsed.content).toBe("a");
  });

  it("keeps spaces after the quote as indent", () => {
    const parsed = parseListLine(">   - a");
    expect(parsed.quotePrefix).toBe("> ");
    expect(parsed.quoteDepth).toBe(1);
    expect(parsed.indent).toBe("  ");
    expect(parsed.indentColumns).toBe(2);
    expect(parsed.prefix).toBe(">   ");
    expect(parsed.content).toBe("a");
  });

  it("counts nested quotes", () => {
    const parsed = parseListLine("> > - a");
    expect(parsed.quotePrefix).toBe("> > ");
    expect(parsed.quoteDepth).toBe(2);
    expect(parsed.indent).toBe("");
    expect(parsed.markerFrom).toBe(4);
    expect(parsed.content).toBe("a");
  });

  it("preserves leading indent before the first quote", () => {
    const parsed = parseListLine("  > - a");
    expect(parsed.quotePrefix).toBe("  > ");
    expect(parsed.quoteDepth).toBe(1);
    expect(parsed.indent).toBe("");
    expect(parsed.prefix).toBe("  > ");
    expect(parsed.content).toBe("a");
  });

  it("parses quote-only lines as empty content", () => {
    for (const line of ["> ", ">", "> > "]) {
      const parsed = parseListLine(line);
      expect(parsed.markerKind).toBe("none");
      expect(parsed.isEmptyContent).toBe(true);
      expect(parsed.content).toBe("");
    }
    expect(parseListLine("> ").quotePrefix).toBe("> ");
    expect(parseListLine("> ").quoteDepth).toBe(1);
    expect(parseListLine("> > ").quoteDepth).toBe(2);
  });

  it("reads a marker directly after the quote", () => {
    const parsed = parseListLine(">- a");
    expect(parsed.quotePrefix).toBe(">");
    expect(parsed.quoteDepth).toBe(1);
    expect(parsed.indent).toBe("");
    expect(parsed.markerKind).toBe("bullet");
    expect(parsed.content).toBe("a");
  });

  it("treats a tab after the quote as indent, not quote space", () => {
    const parsed = parseListLine(">\t- a");
    expect(parsed.quotePrefix).toBe(">");
    expect(parsed.indent).toBe("\t");
    expect(parsed.indentColumns).toBe(4);
    expect(parsed.markerKind).toBe("bullet");
  });
});

describe("indentColumnsOf", () => {
  it.each([
    ["", 4, 0],
    ["  ", 4, 2],
    ["    ", 4, 4],
    ["\t", 4, 4],
    ["\t", 2, 2],
    [" \t", 4, 4],
    ["  \t", 4, 4],
    ["\t ", 4, 5],
    ["\t\t", 4, 8],
    [" \t\t", 4, 8],
  ])("counts %j at tab size %i as %i columns", (indent, tabSize, columns) => {
    expect(indentColumnsOf(indent, tabSize)).toBe(columns);
  });
});

describe("parseListLine thematic breaks", () => {
  it.each([
    "---",
    "***",
    "___",
    "----",
    "- - -",
    "- -- -",
    "* * *",
    "_ _ _",
    "  ---",
    "---   ",
    "> ---",
    "  > ---",
  ])("flags %j as a thematic break, never a list", (line) => {
    const parsed = parseListLine(line);
    expect(parsed.isThematicBreak).toBe(true);
    expect(parsed.markerKind).toBe("none");
    expect(parsed.isList).toBe(false);
    expect(parsed.markerText).toBe("");
    expect(parsed.taskToken).toBe("");
  });

  it.each(["--", "-", "- foo", "***bold***", "___text", "> --"])(
    "does not flag %j",
    (line) => {
      expect(parseListLine(line).isThematicBreak).toBe(false);
    },
  );
});

describe("buildListMarker", () => {
  it("rebuilds bullet, ordered and task markers", () => {
    expect(buildListMarker(parseListLine("- item"))).toBe("- ");
    expect(buildListMarker(parseListLine("* item"))).toBe("* ");
    expect(buildListMarker(parseListLine("+ item"))).toBe("+ ");
    expect(buildListMarker(parseListLine("1. item"))).toBe("1. ");
    expect(buildListMarker(parseListLine("7) item"))).toBe("7) ");
    expect(buildListMarker(parseListLine("- [x] item"))).toBe("- [x] ");
    expect(buildListMarker(parseListLine("3) [?] item"))).toBe("3) [?] ");
  });

  it("renumbers ordered markers", () => {
    expect(buildListMarker(parseListLine("1. item"), { nextNumber: 2 })).toBe(
      "2. ",
    );
    expect(buildListMarker(parseListLine("7) item"), { nextNumber: 8 })).toBe(
      "8) ",
    );
    expect(buildListMarker(parseListLine("- item"), { nextNumber: 9 })).toBe(
      "- ",
    );
  });

  it("resets a task checkbox to unchecked", () => {
    expect(
      buildListMarker(parseListLine("- [x] item"), {
        resetTaskToUnchecked: true,
      }),
    ).toBe("- [ ] ");
    expect(
      buildListMarker(parseListLine("3) [?] item"), {
        resetTaskToUnchecked: true,
      }),
    ).toBe("3) [ ] ");
    expect(
      buildListMarker(parseListLine("- item"), { resetTaskToUnchecked: true }),
    ).toBe("- ");
  });

  it("returns an empty marker when the line is not a list", () => {
    expect(buildListMarker(parseListLine("plain"))).toBe("");
    expect(buildListMarker(parseListLine("---"))).toBe("");
  });
});

describe("block-marker helpers", () => {
  it("keeps splitQuotePrefix", () => {
    expect(splitQuotePrefix("> > body")).toEqual({
      prefix: "> > ",
      body: "body",
    });
    expect(splitQuotePrefix("  plain")).toEqual({
      prefix: "  ",
      body: "plain",
    });
  });

  it("keeps stripBlockMarkers", () => {
    expect(stripBlockMarkers("- [ ] task")).toBe("task");
    expect(stripBlockMarkers("1. item")).toBe("item");
    expect(stripBlockMarkers("## heading")).toBe("heading");
  });

  it("strips ordered task markers completely", () => {
    expect(stripBlockMarkers("1. [ ] task")).toBe("task");
    expect(stripBlockMarkers("1) [x] task")).toBe("task");
    expect(stripBlockMarkers("12. [/] task")).toBe("task");
  });

  it("keeps blockMarkerLength", () => {
    expect(blockMarkerLength("- [ ] task")).toBe(6);
    expect(blockMarkerLength("## heading")).toBe(3);
    expect(blockMarkerLength("plain")).toBe(0);
  });

  it("measures ordered task markers through the checkbox", () => {
    expect(blockMarkerLength("1. [ ] task")).toBe(7);
    expect(blockMarkerLength("1) [x] task")).toBe(7);
  });

  it("keeps bodyWithoutMarkers", () => {
    expect(bodyWithoutMarkers("> 1. item")).toBe("item");
    expect(bodyWithoutMarkers("> 1. [ ] task")).toBe("task");
    expect(bodyWithoutMarkers("- [x] task")).toBe("task");
  });
});
