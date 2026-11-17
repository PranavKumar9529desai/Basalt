/**
 * Scanner test for `scanEmbedWikiLinks` (src/input/embed-utils.ts) — the single
 * scan behind edit-mode embed chips and reading-mode embed media.
 *
 * Regression (ADR-026): the Lezer grammar previously never produced a
 * `WikiLink` node for `![[...]]` (the built-in Image parser swallowed `![`),
 * so this scanner returned nothing and embeds silently stopped rendering.
 * These tests pin the fixed grammar + scanner contract.
 *
 * The scanner reads only `view.state`, so a `{ state }` facade avoids mounting
 * a real EditorView (no DOM required).
 */
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../_helpers";
import {
  parseEmbedDimensions,
  scanEmbedWikiLinks,
} from "../../src/input/embed-utils";
import {
  resetEmbedSyntaxWidth,
  updateEmbedSyntaxWithWidth,
} from "../../src/input/embed-resize";

function scan(doc: string) {
  const { state } = parseMarkdown(doc, { pipes: false });
  return scanEmbedWikiLinks({ state } as unknown as Parameters<
    typeof scanEmbedWikiLinks
  >[0]);
}

describe("scanEmbedWikiLinks", () => {
  it("finds image embeds with subfolder paths", () => {
    const found = scan("![[attachments/photo.png]]");
    expect(found).toEqual([
      { from: 0, to: 26, target: "attachments/photo.png" },
    ]);
  });

  it("finds audio/video/pdf embeds", () => {
    const found = scan("![[sound.mp3]] and ![[clip.webm]] and ![[doc.pdf]]");
    expect(found.map((r) => r.target)).toEqual([
      "sound.mp3",
      "clip.webm",
      "doc.pdf",
    ]);
  });

  it("strips aliases and heading fragments from the target", () => {
    const found = scan("![[wireframe.png|alt text]] ![[note#section]]");
    expect(found.map((r) => r.target)).toEqual(["wireframe.png", "note"]);
  });

  it("finds several embeds and ignores plain wikilinks", () => {
    const found = scan(
      "See [[Plain Note]] and ![[img.png]] and ![[voice.mp3]] together",
    );
    expect(found.map((r) => r.target)).toEqual(["img.png", "voice.mp3"]);
  });

  it("ignores standard markdown images", () => {
    const found = scan("![alt](img.png) and also ![[real.png]]");
    expect(found.map((r) => r.target)).toEqual(["real.png"]);
  });

  it("skips embeds inside fenced code blocks", () => {
    const doc = "```\n![[not-an-embed.png]]\n```\n\ntext";
    const found = scan(doc);
    expect(found).toEqual([]);
  });

  it("extracts dimensions and alt text from wikilink embeds", () => {
    const doc =
      "![[photo.png|300]] ![[diagram.png|300x200]] ![[chart.png|Revenue|400x250]] ![[badge.png|Logo]]";
    const found = scan(doc);
    expect(found).toEqual([
      { from: 0, to: 18, target: "photo.png", width: 300, height: undefined },
      { from: 19, to: 43, target: "diagram.png", width: 300, height: 200 },
      { from: 44, to: 74, target: "chart.png", width: 400, height: 250, alt: "Revenue" },
      { from: 75, to: 94, target: "badge.png", alt: "Logo" },
    ]);
  });
});

describe("parseEmbedDimensions helper", () => {
  it("parses single width, widthxheight, alt with dimensions, and pure alt", () => {
    expect(parseEmbedDimensions("350")).toEqual({ width: 350, height: undefined });
    expect(parseEmbedDimensions("400x300")).toEqual({ width: 400, height: 300 });
    expect(parseEmbedDimensions("My Chart|500")).toEqual({ width: 500, height: undefined, alt: "My Chart" });
    expect(parseEmbedDimensions("Architecture | Diagram|600x400")).toEqual({
      width: 600,
      height: 400,
      alt: "Architecture | Diagram",
    });
    expect(parseEmbedDimensions("Just Caption")).toEqual({ alt: "Just Caption" });
  });
});

describe("syntax width mutation helpers", () => {
  it("updates and resets wikilink dimensions correctly", () => {
    expect(updateEmbedSyntaxWithWidth("![[image.png]]", 300)).toBe("![[image.png|300]]");
    expect(updateEmbedSyntaxWithWidth("![[image.png|200]]", 350)).toBe("![[image.png|350]]");
    expect(updateEmbedSyntaxWithWidth("![[image.png|Caption|200x150]]", 400)).toBe(
      "![[image.png|Caption|400]]",
    );

    expect(resetEmbedSyntaxWidth("![[image.png|300]]")).toBe("![[image.png]]");
    expect(resetEmbedSyntaxWidth("![[image.png|Caption|300x200]]")).toBe("![[image.png|Caption]]");
  });

  it("updates and resets standard markdown image dimensions correctly", () => {
    expect(updateEmbedSyntaxWithWidth("![](image.png)", 300)).toBe("![300](image.png)");
    expect(updateEmbedSyntaxWithWidth("![200](image.png)", 350)).toBe("![350](image.png)");
    expect(updateEmbedSyntaxWithWidth("![Caption|200](image.png)", 400)).toBe("![Caption|400](image.png)");

    expect(resetEmbedSyntaxWidth("![300](image.png)")).toBe("![](image.png)");
    expect(resetEmbedSyntaxWidth("![Caption|300](image.png)")).toBe("![Caption](image.png)");
  });
});
