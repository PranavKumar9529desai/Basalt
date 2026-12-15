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
console.log(`[artifact] ${wasmPath} — frontmatter fixture unchanged (${len} JSON bytes)`);
