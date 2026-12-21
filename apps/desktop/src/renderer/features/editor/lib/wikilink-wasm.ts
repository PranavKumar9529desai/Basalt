/**
 * Renderer binding for the canonical wikilink subpath/outline recognizer
 * (ADR-0145). The artifact and marshalling live elsewhere: this module only
 * hands the loaded WASM exports to the package adapter and installs the host
 * resolver.
 */
import {
  createSubpathRecognizer,
  setHostSubpathResolver,
} from "@workspace/editor/live-preview";
import type {
  CanonicalSubpathRecognizer,
  NoteOutlineScanner,
  SubpathResolver,
  SubpathWasmExports,
} from "@workspace/editor/types";
import { editorWasmExports, initFrontmatterWasm } from "./frontmatter-wasm";

let cachedExports: unknown = null;
let cachedRecognizer: CanonicalSubpathRecognizer | null = null;

/** The marshalling adapter is stateless: rebuild it only when the WASM
 *  instance itself changes (init, or a trap replaced it). */
function recognizer(): CanonicalSubpathRecognizer | null {
  const exports = editorWasmExports();
  if (!exports) {
    cachedExports = null;
    cachedRecognizer = null;
    return null;
  }
  if (exports !== cachedExports) {
    cachedExports = exports;
    cachedRecognizer = createSubpathRecognizer(exports);
  }
  return cachedRecognizer;
}

/** Resolve `#Heading`, `#Parent#Child`, `#^block` or `#[^note]`. */
export const resolveSubpathSync: SubpathResolver = (text, subpath) =>
  recognizer()?.resolve(text, subpath) ?? null;

/** Canonical heading-link cleanup for picker insertion paths. */
export function headingLinkTextSync(raw: string): string | null {
  return recognizer()?.headingLinkText(raw) ?? null;
}

/** Canonical note outline (headings with levels/lines, block ids). Heading
 *  text is cleaned for writing inside `[[#…]]` (per component: a heading
 *  containing `#`, `|`, `^`, `[[`…`]]` or a line break cannot split the link),
 *  so the outline's paths are insertable as-is. */
export const scanNoteOutlineSync: NoteOutlineScanner = (text) => {
  const outline = recognizer()?.scanOutline(text);
  if (!outline) return { headings: [], blocks: [] };
  return {
    ...outline,
    headings: outline.headings.map((heading) => ({
      ...heading,
      text: headingLinkTextSync(heading.text) || heading.text,
    })),
  };
};

/**
 * Install the host subpath resolver at app boot, independent of which lazy
 * editor chunk happens to load first. The readiness promise lets drawing
 * transclusion wait for the WASM engine instead of silently resolving an
 * empty section when a drawing leaf is restored before any markdown editor.
 *
 * `onReady` receives the loaded exports once: the tree index installs the same
 * canonical link rules through it, so normalization/scoping cannot drift
 * between Rust, the backend and the renderer.
 */
export function installSubpathResolver(
  onReady?: (exports: SubpathWasmExports) => void,
): void {
  setHostSubpathResolver(
    (text, subpath) => resolveSubpathSync(text, subpath),
    initFrontmatterWasm(),
  );
  if (onReady) {
    void initFrontmatterWasm().then(() => {
      const exports = editorWasmExports();
      if (exports) onReady(exports);
    });
  }
}
