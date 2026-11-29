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
    const json = new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ex.fm_ptr(), len));
    expect(JSON.parse(json)).toEqual(EXPECTED);
  });
});
