import { describe, expect, it } from "vitest";
import { cleanPaste } from "../../src/input/paste-cleaner";

const ANSI = "\u001b[0;32m";

describe("cleanPaste — safe (always-on) pass", () => {
  it("leaves clean markdown untouched", () => {
    const input = "# Title\n\nSome **bold** text\n\n- one\n- two";
    expect(cleanPaste(input)).toBe(input);
  });

  it("strips ANSI CSI/OSC/bare-ESC and orphaned SGR codes", () => {
    const input = `${ANSI}all green${ANSI.replace("\u001b", "")}`;
    expect(cleanPaste(input)).toBe("all green");
  });

  it("collapses CR/CRLF and keeps the last carriage-return frame", () => {
    const clamped = "first frame\rsecond frame\nnext line\r\n";
    expect(cleanPaste(clamped)).toBe("second frame\nnext line");
  });

  it("removes terminal chrome glyphs at line start", () => {
    expect(cleanPaste("● ⏺ doing work\n⎿ still doing\nplain")).toBe(
      "doing work\nstill doing\nplain",
    );
  });

  it("normalizes unicode whitespace and removes zero-width characters", () => {
    // NBSP and friends become a real space; ZWNJ/ZWJ vanish entirely.
    expect(cleanPaste("a\u00a0b\u200cc")).toBe("a bc");
    expect(cleanPaste("a\u202fb")).toBe("a b");
  });

  it("trims trailing terminal padding", () => {
    expect(cleanPaste("line one      \t\nline two   ")).toBe(
      "line one\nline two",
    );
  });

  it("dedents a uniform shared prefix", () => {
    expect(cleanPaste("    alpha\n    beta\n      gamma")).toBe(
      "alpha\nbeta\n  gamma",
    );
  });

  it("trims edge blank lines and collapses blank runs", () => {
    expect(cleanPaste("\n\n\nalpha\n\n\n\nbeta\n\n\n")).toBe("alpha\n\nbeta");
  });
});

describe("cleanPaste — format pass (Ctrl/Cmd+Shift+V)", () => {
  it("reconstructs ▎ quote bars as blockquotes", () => {
    expect(cleanPaste("▎ quoted wisdom", { format: true })).toBe(
      "> quoted wisdom",
    );
  });

  it("fences runs of line-numbered output", () => {
    const input = "Here is the file:\n1\tconst x = 1;\n2\tconst y = 2;";
    expect(cleanPaste(input, { format: true })).toBe(
      "Here is the file:\n```\nconst x = 1;\nconst y = 2;\n```",
    );
  });

  it("leaves short-numbered prose lines alone (12:30, 1.5 ok)", () => {
    expect(cleanPaste("I left at 12:30 today.", { format: true })).toBe(
      "I left at 12:30 today.",
    );
  });

  it("re-sequences terminal-cycled list markers", () => {
    const input = "a. one\nb. two";
    expect(cleanPaste(input, { format: true })).toBe("1. one\n2. two");
  });

  it("removes spinner and truncation chrome lines", () => {
    const input =
      "✻ Cogitating… (esc to interrupt)\nreal content\n… +47 lines (ctrl+o to expand)";
    expect(cleanPaste(input, { format: true })).toBe("real content");
  });

  it("separates duplicated message prefixes from their content", () => {
    const input = "⏺ first note\n\n⏵ second note";
    expect(cleanPaste(input, { format: true })).toBe(
      "first note\n\nsecond note",
    );
  });

  it("reflows wrapped prose without touching blocks or fences", () => {
    const input =
      "Here is a wrapped paragraph that the terminal\nsplit across lines and\nnothing special follows\n\n# Heading\n\n```\nfence line one\nfence line two\n```";
    expect(cleanPaste(input, { format: true })).toBe(
      "Here is a wrapped paragraph that the terminal split across lines and nothing special follows\n\n# Heading\n\n```\nfence line one\nfence line two\n```",
    );
  });

  it("newlines survive clean-markdown round trips", () => {
    const input = "a\n\nb\n\nc";
    const out = cleanPaste(cleanPaste(input, { format: true }), {
      format: true,
    });
    expect(out).toBe(input);
  });
});

describe("cleanPaste — safety rails", () => {
  it("handles empty and control-loaded inputs without error", () => {
    expect(cleanPaste("")).toBe("");
    expect(cleanPaste("\u0000\u001f\u007f", { format: true })).toBe("");
  });

  it("does not mangle ordinary list text with brackets/times", () => {
    const input = "[12:30] done ×2\n1. step";
    expect(cleanPaste(input, { format: true })).toBe(input);
  });
});
