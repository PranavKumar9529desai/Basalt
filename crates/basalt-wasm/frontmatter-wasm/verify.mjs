// Headless proof: load the COMMITTED frontmatter artifact (the file the renderer
// ships) and drive the same alloc→parse→read C-ABI sequence as the editor's
// frontmatter-wasm.ts. Fails the build if post-processing changed what parses.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const COMMITTED_ARTIFACT = fileURLToPath(
  new URL(
    "../../../apps/desktop/src/renderer/features/editor/components/frontmatter.wasm",
    import.meta.url,
  ),
);
const wasmPath = process.argv[2] ?? COMMITTED_ARTIFACT;
const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
const e = instance.exports;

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

// ABI hardening probes (ADR-0140 decision 33): misuse returns error codes
// instead of trapping, and a corrected call afterwards still parses.
if (e.fm_parse(0, 0) !== -1) {
  throw new Error(`${wasmPath}: fm_parse before fm_alloc must return -1 (not allocated)`);
}
if (e.fm_alloc(64 * 1024 * 1024 + 1) !== 0) {
  throw new Error(`${wasmPath}: fm_alloc above the 64 MiB cap must refuse (return 0)`);
}

const bytes = new TextEncoder().encode(FIXTURE);
const ptr = e.fm_alloc(bytes.length);
new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
if (e.fm_parse(ptr + 1, bytes.length) !== -2) {
  throw new Error(`${wasmPath}: fm_parse with a wrong offset must return -2 (offset mismatch)`);
}
const len = e.fm_parse(ptr, bytes.length);
const json = new TextDecoder().decode(new Uint8Array(e.memory.buffer, e.fm_ptr(), len));

if (len === 0 || JSON.stringify(JSON.parse(json)) !== JSON.stringify(EXPECTED)) {
  throw new Error(`${wasmPath}: frontmatter fixture parsed to an unexpected model: ${json}`);
}

// Canonical subpath recognizer shares this artifact (ADR-0145). Same
// alloc → write → call → read contract as the frontmatter entry points.
const DOC = "# Parent\n## Child\n- a\n  - b ^blk\n";
const docBytes = new TextEncoder().encode(DOC);
const docPtr = e.fm_alloc(docBytes.length);
new Uint8Array(e.memory.buffer, docPtr, docBytes.length).set(docBytes);

const readResult = (resultLen) =>
  JSON.parse(new TextDecoder().decode(new Uint8Array(e.memory.buffer, e.fm_ptr(), resultLen)));

const selector = new TextEncoder().encode("Parent#Child");
const selectorPtr = e.wl_alloc_selector(selector.length);
new Uint8Array(e.memory.buffer, selectorPtr, selector.length).set(selector);
const headingLen = e.wl_resolve(docPtr, docBytes.length, selectorPtr, selector.length);
const heading = readResult(headingLen);
if (heading.kind !== "heading" || heading.label !== "Child" || heading.from !== 9) {
  throw new Error(`${wasmPath}: nested heading resolved incorrectly: ${JSON.stringify(heading)}`);
}

const blockSelector = new TextEncoder().encode("^blk");
const blockPtr = e.wl_alloc_selector(blockSelector.length);
new Uint8Array(e.memory.buffer, blockPtr, blockSelector.length).set(blockSelector);
const blockLen = e.wl_resolve(docPtr, docBytes.length, blockPtr, blockSelector.length);
const block = readResult(blockLen);
if (block.kind !== "block" || block.text !== "- b") {
  throw new Error(`${wasmPath}: list block resolved incorrectly: ${JSON.stringify(block)}`);
}

const outlineLen = e.wl_outline(docPtr, docBytes.length);
const outline = readResult(outlineLen);
if (outline.headings.map((h) => h.text).join(",") !== "Parent,Child" || outline.blocks.join(",") !== "blk") {
  throw new Error(`${wasmPath}: outline scan diverged: ${JSON.stringify(outline)}`);
}

const headingText = new TextEncoder().encode("A: B # C");
const headingPtr = e.fm_alloc(headingText.length);
new Uint8Array(e.memory.buffer, headingPtr, headingText.length).set(headingText);
const cleanedLen = e.wl_heading_link(headingPtr, headingText.length);
const cleaned = readResult(cleanedLen);
if (cleaned !== "A B C") {
  throw new Error(`${wasmPath}: heading-link cleanup diverged: ${JSON.stringify(cleaned)}`);
}

// Canonical link rules (tree index + unresolved-link creation): the same
// normalization/scoping/ordering table Rust uses everywhere.
const writeInput = (text) => {
  const bytes = new TextEncoder().encode(text);
  const ptr = e.fm_alloc(bytes.length);
  new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
  return { ptr, len: bytes.length };
};
const writeSelector = (text) => {
  const bytes = new TextEncoder().encode(text);
  const ptr = e.wl_alloc_selector(bytes.length);
  new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
  return { ptr, len: bytes.length };
};
const raw = writeInput("../Up");
const source = writeSelector("Notes/Sub/A.md");
const lookup = readResult(e.wl_link_lookup(raw.ptr, raw.len, source.ptr, source.len));
if (
  lookup.text !== "../Up" ||
  lookup.key !== "notes/up" ||
  lookup.scope !== "exact" ||
  lookup.path !== "Notes/Up"
) {
  throw new Error(`${wasmPath}: link lookup diverged: ${JSON.stringify(lookup)}`);
}
const compareSource = writeInput("projects/Source.md");
const comparePayload = writeSelector(
  '["projects/plan.md",3,"archive/plan.md",3]',
);
const order = readResult(
  e.wl_compare_candidates(
    compareSource.ptr,
    compareSource.len,
    comparePayload.ptr,
    comparePayload.len,
  ),
);
if (order !== -1) {
  throw new Error(`${wasmPath}: candidate ordering diverged: ${JSON.stringify(order)}`);
}
console.log(`[artifact] ${wasmPath} — frontmatter fixture unchanged (${len} JSON bytes); subpath/outline ABI verified`);
