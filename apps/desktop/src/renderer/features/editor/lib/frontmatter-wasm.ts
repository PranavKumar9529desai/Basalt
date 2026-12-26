import init from "../components/frontmatter.wasm?init";
import type { FrontmatterModel } from "@workspace/editor/types";

export interface EditorWasmExports {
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
}

/** Structural contract satisfied by the host-owned `WasmRuntimeService`. */
export interface EditorWasmRuntimeLike {
  readonly exports: unknown | null;
  ensureLoaded(): Promise<unknown>;
  reset(): void;
  registerLinkRulesInstaller(installer: (exports: unknown) => void): {
    dispose(): void;
  };
}

interface ParseFailureSlot {
  failed: boolean;
}
const PARSE_FAILURE = Symbol("basalt.frontmatterParseFailed");

let boundRuntime: EditorWasmRuntimeLike | null = null;

function parseFailure(runtime: EditorWasmRuntimeLike | null): boolean {
  if (!runtime) return false;
  return Boolean(
    (runtime as unknown as Record<symbol, ParseFailureSlot | undefined>)[
      PARSE_FAILURE
    ]?.failed,
  );
}

function setParseFailure(
  runtime: EditorWasmRuntimeLike | null,
  failed: boolean,
): void {
  if (!runtime) return;
  const slot = runtime as unknown as Record<symbol, ParseFailureSlot | undefined>;
  slot[PARSE_FAILURE] = { failed };
}

/** Bind the active host-owned `WasmRuntimeService` for synchronous editor reads. */
export function bindEditorWasmRuntime(
  runtime: EditorWasmRuntimeLike | null,
): void {
  boundRuntime = runtime;
  setParseFailure(runtime, false);
}

/** Current bound host WASM runtime, if any. */
export function getEditorWasmRuntime(): EditorWasmRuntimeLike | null {
  return boundRuntime;
}

/** Pure loader handed to the host `WasmRuntimeService` (no module cache). */
export async function loadEditorWasmExports(): Promise<EditorWasmExports> {
  const instance = (await init()) as unknown as WebAssembly.Instance;
  return (
    (instance.exports as unknown as EditorWasmExports) ??
    (instance as unknown as EditorWasmExports)
  );
}

/**
 * Trigger lazy loading through the host-owned `WasmRuntimeService`. Swallows
 * rejection after the host records error state so callers keep booting; a
 * subsequent call or `host.wasm.retry()` re-runs the loader.
 */
export async function initFrontmatterWasm(): Promise<void> {
  if (!boundRuntime) return;
  try {
    await boundRuntime.ensureLoaded();
    setParseFailure(boundRuntime, false);
  } catch (err) {
    setParseFailure(boundRuntime, true);
    console.error("[frontmatter-wasm] init failed:", err);
  }
}

/**
 * Synchronous YAML-frontmatter parse on the keystroke path. Reads exports
 * directly from the bound host `WasmRuntimeService` and resets the host
 * runtime if the instance traps.
 */
export function parseFrontmatterSync(text: string): FrontmatterModel | null {
  const ex = editorWasmExports();
  if (!ex) return null;
  const encoded = new TextEncoder().encode(text);
  const ptr = ex.fm_alloc(encoded.length);
  if (ptr === 0) {
    if (!parseFailure(boundRuntime)) {
      setParseFailure(boundRuntime, true);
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
      if (!parseFailure(boundRuntime)) {
        setParseFailure(boundRuntime, true);
        console.error(`[frontmatter-wasm] fm_parse error code ${len}`);
      }
      return null;
    }
    setParseFailure(boundRuntime, false);
    // Re-fetch buffer after the call: wasm may have grown memory.
    const out = new Uint8Array(ex.memory.buffer, ex.fm_ptr(), len);
    const model = JSON.parse(new TextDecoder().decode(out)) as FrontmatterModel;
    return model.diagnostics.some((d) => d.kind === "invalidYaml")
      ? null
      : model;
  } catch (err) {
    boundRuntime?.reset();
    if (!parseFailure(boundRuntime)) {
      setParseFailure(boundRuntime, true);
      console.error("[frontmatter-wasm] parse failed:", err);
    }
    return null;
  }
}

/** The loaded editor WASM instance from the host service, or `null`. */
export function editorWasmExports(): EditorWasmExports | null {
  return (boundRuntime?.exports as EditorWasmExports | null) ?? null;
}
