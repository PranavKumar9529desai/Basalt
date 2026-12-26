/**
 * Renderer binding for the canonical wikilink subpath/outline recognizer
 * (ADR-0145). All loading, caching, retry, and link-rule subscription state
 * lives on the host-owned `WasmRuntimeService`.
 */
import {
  createSubpathRecognizer,
  setHostSubpathResolver,
} from "@workspace/editor/live-preview";
import type {
  CanonicalSubpathRecognizer,
  DocumentItemScanner,
  NoteOutlineScanner,
  SubpathResolver,
  SubpathWasmExports,
} from "@workspace/editor/types";
import {
  editorWasmExports,
  getEditorWasmRuntime,
  initFrontmatterWasm,
  type EditorWasmRuntimeLike,
} from "./frontmatter-wasm";

interface RecognizerSlot {
  exports: unknown;
  recognizer: CanonicalSubpathRecognizer | null;
}
const RECOGNIZER_CACHE = Symbol("basalt.wikilinkRecognizerCache");

function recognizer(): CanonicalSubpathRecognizer | null {
  const exports = editorWasmExports();
  if (!exports) return null;
  const host = getEditorWasmRuntime();
  if (!host) return createSubpathRecognizer(exports);
  const slot = host as unknown as Record<symbol, RecognizerSlot | undefined>;
  const cached = slot[RECOGNIZER_CACHE];
  if (cached && cached.exports === exports && cached.recognizer) {
    return cached.recognizer;
  }
  const recognizer = createSubpathRecognizer(exports);
  slot[RECOGNIZER_CACHE] = { exports, recognizer };
  return recognizer;
}

/** Resolve `#Heading`, `#Parent#Child`, `#^block` or `#[^note]`. */
export const resolveSubpathSync: SubpathResolver = (text, subpath) =>
  recognizer()?.resolve(text, subpath) ?? null;

/** Canonical heading-link cleanup for picker insertion paths. */
export function headingLinkTextSync(raw: string): string | null {
  return recognizer()?.headingLinkText(raw) ?? null;
}

/** Canonical note outline with heading link text cleaned for `[[#…]]`. */
export const scanNoteOutlineSync: NoteOutlineScanner = (text) => {
  const outline = recognizer()?.scanOutline(text);
  if (!outline) return { headings: [], blocks: [] };
  const headings = outline.headings.flatMap((heading) => {
    const cleaned = headingLinkTextSync(heading.text);
    return cleaned ? [{ ...heading, text: cleaned }] : [];
  });
  return { ...outline, headings };
};

/** Canonical heading-item scan for the margin outline rail. */
export const scanDocumentItemsSync: DocumentItemScanner = (text) => {
  try {
    return recognizer()?.scanDocumentItems(text) ?? { items: [] };
  } catch {
    return { items: [] };
  }
};

/**
 * Install the host subpath resolver backed by the single host-owned
 * `WasmRuntimeService` and optionally register a link-rule installer on it.
 */
export function installSubpathResolver(
  onReady?: (exports: SubpathWasmExports) => void,
  runtime?: EditorWasmRuntimeLike,
): { dispose(): void } {
  const host = runtime ?? getEditorWasmRuntime();
  const ready = host
    ? host.ensureLoaded().then(
        () => undefined,
        () => undefined,
      )
    : initFrontmatterWasm();
  setHostSubpathResolver(
    (text, subpath) => resolveSubpathSync(text, subpath),
    ready,
  );
  if (!onReady || !host) return { dispose: () => {} };
  return host.registerLinkRulesInstaller((exports) => {
    try {
      onReady(exports as SubpathWasmExports);
    } catch (err) {
      console.error("[wikilink-wasm] link rules install failed:", err);
    }
  });
}
