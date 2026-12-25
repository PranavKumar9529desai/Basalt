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

let cachedExports: unknown = null;
let cachedRecognizer: CanonicalSubpathRecognizer | null = null;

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
