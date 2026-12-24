import init from "../components/frontmatter.wasm?init";
import type { FrontmatterModel } from "@workspace/editor/types";

export type EditorWasmExports = {
  fm_alloc(capacity: number): number;
  fm_parse(input_offset: number, input_len: number): number;
  fm_ptr(): number;
  fm_len(): number;
  wl_alloc_selector(capacity: number): number;
  wl_resolve(
    input_offset: number,
    input_len: number,
    selector_offset: number,
    selector_len: number,
  ): number;
  wl_outline(input_offset: number, input_len: number): number;
  wl_document_items(input_offset: number, input_len: number): number;
  wl_heading_link(input_offset: number, input_len: number): number;
  wl_link_lookup(
    input_offset: number,
    input_len: number,
    source_offset: number,
    source_len: number,
  ): number;
  wl_compare_candidates(
    input_offset: number,
    input_len: number,
    selector_offset: number,
    selector_len: number,
  ): number;
  memory: WebAssembly.Memory;
};

let ex: EditorWasmExports | null = null;
let ready: Promise<void> | null = null;
let failed = false;

type WasmInitListener = (exports: EditorWasmExports) => void;
const initListeners = new Set<WasmInitListener>();

/**
 * Observe every successful (re)initialization of the WASM instance. A trap
 * drops the instance and the next init builds a fresh one, so consumers that
 * hold an instance-bound adapter (the link rules) reinstall from here instead
 * of pinning the dead exports forever.
 */
export function onEditorWasmInit(listener: WasmInitListener): () => void {
  initListeners.add(listener);
  return () => initListeners.delete(listener);
}

function notifyInitListeners(exports: EditorWasmExports): void {
  for (const listener of initListeners) {
    try {
      listener(exports);
    } catch (err) {
      console.error("[frontmatter-wasm] init listener failed:", err);
    }
  }
}

/**
 * Load the frontmatter engine WASM (ADR-015 rule 2). Idempotent; safe to call
 * from many tabs. The boot race is handled by awaiting this BEFORE creating an
 * EditorState that could contain frontmatter (see EditorView.showTab).
 *
 * A failed attempt is not latched: the cached promise is dropped so the next
 * call re-runs `init()` and can recover with a fresh instance.
 */
export async function initFrontmatterWasm(): Promise<void> {
  if (ready) return ready;
  ready = (async () => {
    // vite-plugin-wasm's `?init` resolves to the WebAssembly.Instance; the
    // C-ABI functions (and `memory`) live on `instance.exports`.
    const instance = (await init()) as unknown as WebAssembly.Instance;
    ex =
      (instance.exports as unknown as EditorWasmExports) ??
      (instance as unknown as EditorWasmExports);
    failed = false;
    notifyInitListeners(ex);
  })().catch((err) => {
    ready = null;
    ex = null;
    failed = true;
    console.error("[frontmatter-wasm] init failed:", err);
  });
  return ready;
}

/**
 * Synchronous YAML-frontmatter parse (ADR-015 rule 2/4): the keystroke-path
 * parser. Runs inside the decoration state field on the same transaction that
 * changed the frontmatter, so the per-view model is always fresh and surgical
 * span edits re-render without a round trip. Returns null when WASM isn't
 * loaded yet or the text has no frontmatter.
 */
export function parseFrontmatterSync(text: string): FrontmatterModel | null {
  if (!ex) return null;
  const encoded = new TextEncoder().encode(text);
  const ptr = ex.fm_alloc(encoded.length);
  if (ptr === 0) {
    // fm_alloc refuses capacities above its cap; treat as a failed parse.
    if (!failed) {
      failed = true;
      console.error("[frontmatter-wasm] fm_alloc refused oversized input");
    }
    return null;
  }
  const mem = ex.memory.buffer;
  new Uint8Array(mem, ptr, encoded.length).set(encoded);
  try {
    const len = ex.fm_parse(ptr, encoded.length);
    if (typeof len !== "number" || len === 0) return null;
    if (len < 0) {
      // ABI error code (see frontmatter-wasm lib.rs): log once, no result.
      if (!failed) {
        failed = true;
        console.error(`[frontmatter-wasm] fm_parse error code ${len}`);
      }
      return null;
    }
    failed = false;
    // Re-fetch the buffer after the call: wasm may have grown memory.
    const out = new Uint8Array(ex.memory.buffer, ex.fm_ptr(), len);
    const model = JSON.parse(new TextDecoder().decode(out)) as FrontmatterModel;
    // A block the indexer cannot read gets the raw-YAML presentation: the
    // properties widget edits spans from this model, so a lenient parse here
    // would re-create the panel/index divergence (ADR-015 rule 1).
    return model.diagnostics.some((d) => d.kind === "invalidYaml")
      ? null
      : model;
  } catch (err) {
    // The instance trapped or is otherwise unusable: drop it so the next
    // initFrontmatterWasm() call instantiates a fresh one instead of
    // re-entering the broken instance on every keystroke.
    ex = null;
    ready = null;
    if (!failed) {
      failed = true;
      console.error("[frontmatter-wasm] parse failed:", err);
    }
    return null;
  }
}

/** The loaded editor WASM instance, or `null` before init / after a trap. */
export function editorWasmExports(): EditorWasmExports | null {
  return ex;
}
