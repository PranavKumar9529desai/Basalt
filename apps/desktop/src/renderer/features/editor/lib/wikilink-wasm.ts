/**
 * Renderer binding for the canonical wikilink subpath/outline recognizer
 * (ADR-0145). The artifact and marshalling live elsewhere: this module only
 * hands the loaded WASM exports to the package adapter and installs the host
 * resolver used by drawing transclusion.
 */
import {
  createSubpathRecognizer,
  setHostSubpathResolver,
} from "@workspace/editor/live-preview";
import type {
  CanonicalSubpathRecognizer,
  NoteOutlineScanner,
  SubpathResolver,
} from "@workspace/editor/types";
import { editorWasmExports } from "./frontmatter-wasm";

function recognizer(): CanonicalSubpathRecognizer | null {
  const exports = editorWasmExports();
  return exports ? createSubpathRecognizer(exports) : null;
}

/** Resolve `#Heading`, `#Parent#Child`, `#^block` or `#[^note]`. */
export const resolveSubpathSync: SubpathResolver = (text, subpath) =>
  recognizer()?.resolve(text, subpath) ?? null;

/** Canonical note outline (headings with levels/lines, block ids). */
export const scanNoteOutlineSync: NoteOutlineScanner = (text) =>
  recognizer()?.scanOutline(text) ?? { headings: [], blocks: [] };

setHostSubpathResolver((text, subpath) => resolveSubpathSync(text, subpath));
