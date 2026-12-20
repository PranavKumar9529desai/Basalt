// Seam: the committed frontmatter engine must keep parsing the same fixture
// into the same model after the size pass. The expected JSON below was captured
// from the pre-size-pass artifact, so it is an independent known-good literal.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

interface FmExports {
  memory: WebAssembly.Memory;
  fm_alloc(capacity: number): number;
  fm_parse(offset: number, length: number): number;
  fm_ptr(): number;
  fm_len(): number;
  wl_alloc_selector(capacity: number): number;
  wl_resolve(
    inputOffset: number,
    inputLen: number,
    selectorOffset: number,
    selectorLen: number,
  ): number;
  wl_outline(inputOffset: number, inputLen: number): number;
  wl_heading_link(inputOffset: number, inputLen: number): number;
}

const ARTIFACT = fileURLToPath(
  new URL(
    "../../apps/desktop/src/renderer/features/editor/components/frontmatter.wasm",
    import.meta.url,
  ),
);

const FIXTURE = "---\ntitle: Size pass\npublished: true\n---\nBody text.";
const EXPECTED = {
  entries: [
    {
      key: "title",
      value: { type: "text", value: "Size pass" },
      keySpan: { start: 4, end: 9 },
      valueSpan: { start: 11, end: 20 },
    },
    {
      key: "published",
      value: { type: "checkbox", value: true },
      keySpan: { start: 21, end: 30 },
      valueSpan: { start: 32, end: 36 },
    },
  ],
  diagnostics: [],
  blockSpan: { start: 0, end: 37 },
};

describe("committed frontmatter artifact", () => {
  it("parses the fixture into the pre-size-pass model", async () => {
    const { instance } = await WebAssembly.instantiate(readFileSync(ARTIFACT), {});
    const ex = instance.exports as unknown as FmExports;

    const bytes = new TextEncoder().encode(FIXTURE);
    const ptr = ex.fm_alloc(bytes.length);
    new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);

    const len = ex.fm_parse(ptr, bytes.length);
    expect(len).toBeGreaterThan(0);
    const json = new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ex.fm_ptr(), len));
    expect(JSON.parse(json)).toEqual(EXPECTED);
  });

  it("exposes the canonical subpath/outline recognizer", async () => {
    // Same rules as basalt_parser::subpath's public API tests: this proves the
    // renderer entry is the same implementation, not a reimplementation.
    const { instance } = await WebAssembly.instantiate(readFileSync(ARTIFACT), {});
    const ex = instance.exports as unknown as FmExports;
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const result = (len: number) =>
      JSON.parse(decoder.decode(new Uint8Array(ex.memory.buffer, ex.fm_ptr(), len)));

    const doc = "# Parent\n## Child\n- a\n  - b ^blk\n";
    const docBytes = encoder.encode(doc);
    const docPtr = ex.fm_alloc(docBytes.length);
    new Uint8Array(ex.memory.buffer, docPtr, docBytes.length).set(docBytes);

    const writeSelector = (text: string) => {
      const bytes = encoder.encode(text);
      const ptr = ex.wl_alloc_selector(bytes.length);
      new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
      return { ptr, len: bytes.length };
    };

    const headingSelector = writeSelector("Parent#Child");
    const heading = result(
      ex.wl_resolve(docPtr, docBytes.length, headingSelector.ptr, headingSelector.len),
    );
    expect(heading.kind).toBe("heading");
    expect(heading.label).toBe("Child");
    expect(heading.from).toBe(9);

    const blockSelector = writeSelector("^BLK");
    const block = result(
      ex.wl_resolve(docPtr, docBytes.length, blockSelector.ptr, blockSelector.len),
    );
    expect(block.kind).toBe("block");
    expect(block.text).toBe("- b");

    const outline = result(ex.wl_outline(docPtr, docBytes.length));
    expect(outline.headings.map((h: { text: string }) => h.text)).toEqual([
      "Parent",
      "Child",
    ]);
    expect(outline.blocks).toEqual(["blk"]);

    const headingText = encoder.encode("A: B # C");
    const headingPtr = ex.fm_alloc(headingText.length);
    new Uint8Array(ex.memory.buffer, headingPtr, headingText.length).set(headingText);
    expect(result(ex.wl_heading_link(headingPtr, headingText.length))).toBe("A B C");
  });

  it("returns error codes for ABI misuse instead of trapping, then recovers", async () => {
    const { instance } = await WebAssembly.instantiate(readFileSync(ARTIFACT), {});
    const ex = instance.exports as unknown as FmExports;

    // No fm_alloc yet on this fresh instance.
    expect(ex.fm_parse(0, 0)).toBe(-1);
    // Above the crate's 64 MiB input cap (mirrors FM_MAX_INPUT_BYTES in lib.rs).
    expect(ex.fm_alloc(64 * 1024 * 1024 + 1)).toBe(0);

    const bytes = new TextEncoder().encode(FIXTURE);
    const ptr = ex.fm_alloc(bytes.length);
    new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
    expect(ex.fm_parse(ptr + 1, bytes.length)).toBe(-2);
    expect(ex.fm_ptr()).toBe(0);

    // The corrected call on the same instance still parses.
    const len = ex.fm_parse(ptr, bytes.length);
    expect(len).toBeGreaterThan(0);
    const json = new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ex.fm_ptr(), len));
    expect(JSON.parse(json)).toEqual(EXPECTED);
  });
});
