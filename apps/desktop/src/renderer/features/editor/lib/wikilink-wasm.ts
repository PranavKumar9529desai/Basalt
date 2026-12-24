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
import type { DocumentItemScanner } from "@workspace/editor/types";
import type {
  CanonicalSubpathRecognizer,
  NoteOutlineScanner,
  SubpathResolver,
  SubpathWasmExports,
} from "@workspace/editor/types";
import { editorWasmExports, initFrontmatterWasm, onEditorWasmInit } from "./frontmatter-wasm";

let cachedExports: unknown = null;
let cachedRecognizer: CanonicalSubpathRecognizer | null = null;

/** Latest rules installer handed to `installSubpathResolver`; re-run after
 *  every successful WASM (re)init so a recovered instance does not leave the
 *  tree index pinned to dead exports. */
let rulesInstaller: ((exports: SubpathWasmExports) => void) | null = null;
let subscribedToWasm = false;

function installLinkRules(exports: SubpathWasmExports): void {
  if (!rulesInstaller) return;
  try {
    rulesInstaller(exports);
  } catch (err) {
    // A broken rules adapter does not take boot down with it.
    console.error("[wikilink-wasm] link rules install failed:", err);
  }
}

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
 *  so the outline's paths are insertable as-is. A heading whose cleaned text is
 *  empty (nothing but link-breaking characters) is skipped: inserting it would
 *  produce a `[[#]]` link that points nowhere. */
export const scanNoteOutlineSync: NoteOutlineScanner = (text) => {
  const outline = recognizer()?.scanOutline(text);
  if (!outline) return { headings: [], blocks: [] };
  const headings = outline.headings.flatMap((heading) => {
    const cleaned = headingLinkTextSync(heading.text);
    return cleaned ? [{ ...heading, text: cleaned }] : [];
  });
  return { ...outline, headings };
};

/** Canonical document-item scan (headings + list items) for the rail. */
export const scanDocumentItemsSync: DocumentItemScanner = (text) => {
  try {
    return recognizer()?.scanDocumentItems(text) ?? { items: [] };
  } catch {
    return { items: [] };
  }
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
  if (!onReady) return;
  // Keep the latest installer and re-run it after every successful init, so a
  // failed boot or a trap-recovered instance reinstalls the canonical link
  // rules instead of leaving a null/stale adapter behind.
  rulesInstaller = onReady;
  if (!subscribedToWasm) {
    subscribedToWasm = true;
    onEditorWasmInit((exports) =>
      installLinkRules(exports as unknown as SubpathWasmExports),
    );
  }
  const loaded = editorWasmExports();
  if (loaded) installLinkRules(loaded as unknown as SubpathWasmExports);
}
