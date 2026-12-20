/**
 * Wikilink subpath resolution seam (ADR-0145).
 *
 * Matching lives in the canonical Rust recognizer
 * (`basalt_parser::subpath::resolve_subpath`) and reaches the renderer through
 * the WASM seam. This module only carries the host-injected resolver, so
 * navigation, hover preview and drawing transclusion cannot drift into
 * private parsers.
 */
import {
  Facet,
  StateEffect,
  StateField,
  type EditorState,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  type DecorationSet,
} from "@codemirror/view";
import { foldedRanges, unfoldEffect } from "@codemirror/language";
import type {
  CanonicalSubpathRecognizer,
  ScannedNoteOutline,
  SubpathResolution,
  SubpathResolver,
  SubpathWasmExports,
} from "../types";

/** Canonical resolver for one editor state. Injected by the host. */
export const subpathResolverFacet = Facet.define<
  SubpathResolver | undefined,
  SubpathResolver | undefined
>({ combine: (values) => values[0] });

/**
 * Resolver for callers without an `EditorState` (drawing transclusion).
 * The host installs it once at boot; `null` until then.
 */
let hostSubpathResolver: SubpathResolver | null = null;

export function setHostSubpathResolver(
  resolve: SubpathResolver | null,
): void {
  hostSubpathResolver = resolve;
}

/** Resolve against the host-installed recognizer; `null` when unavailable. */
export function resolveSubpathText(
  text: string,
  subpath: string,
): ReturnType<SubpathResolver> {
  return hostSubpathResolver?.(text, subpath) ?? null;
}

/** Full canonical resolution for `subpath` in `state`, if a resolver is injected. */
export function findSubpathResolution(
  state: EditorState,
  subpath: string,
): ReturnType<SubpathResolver> {
  return state.facet(subpathResolverFacet)?.(state.doc.toString(), subpath) ?? null;
}

/** Start offset of the resolved subpath, or `null`. Existing public contract. */
export function findSubpathOffset(
  state: EditorState,
  subpath: string,
): number | null {
  return findSubpathResolution(state, subpath)?.from ?? null;
}

/** How long a resolved subpath stays highlighted. */
export const SUBPATH_FLASH_MS = 900;

export const subpathFlashEffect = StateEffect.define<{
  from: number;
  to: number;
} | null>();

/** Short-lived mark over the resolved range; cleared by the dispatcher. */
export const subpathFlashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(flash, tr) {
    flash = flash.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(subpathFlashEffect)) {
        flash = effect.value
          ? Decoration.set([
              Decoration.mark({ class: "cm-subpath-flash" }).range(
                effect.value.from,
                effect.value.to,
              ),
            ])
          : Decoration.none;
      }
    }
    return flash;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const subpathFlashTheme = EditorView.baseTheme({
  ".cm-subpath-flash": {
    backgroundColor: "var(--sat-accent-primary)",
    color: "var(--sat-text-on-accent)",
    borderRadius: "2px",
  },
});

/** Folded ranges covering `pos`, outermost first. */
export function coveringFolds(
  state: EditorState,
  pos: number,
): { from: number; to: number }[] {
  const covered: { from: number; to: number }[] = [];
  const folded = foldedRanges(state);
  for (let iter = folded.iter(pos); iter.value; iter.next()) {
    if (iter.from <= pos && iter.to >= pos) {
      covered.push({ from: iter.from, to: iter.to });
    }
  }
  return covered;
}

/**
 * Reveal a resolved range: unfold anything covering its start, scroll it into
 * view, select the start and flash the range. Returns `false` when the range
 * is not inside the document.
 */
export function revealSubpathRange(
  view: EditorView,
  from: number,
  to: number,
): boolean {
  const length = view.state.doc.length;
  if (from < 0 || from > length) return false;
  const start = Math.min(from, length);
  const end = Math.min(Math.max(to, start), length);
  const effects: StateEffect<unknown>[] = coveringFolds(view.state, start).map(
    (range) => unfoldEffect.of(range),
  );
  effects.push(subpathFlashEffect.of({ from: start, to: end }));
  view.dispatch({
    selection: { anchor: start },
    effects: [...effects, EditorView.scrollIntoView(start, { y: "start" })],
  });
  // `scrollIntoView` can decline a target outside the rendered viewport
  // (no coordinates yet). The line block's top is known from the height map,
  // so scroll there directly; the effect above still handles the in-view case
  // and horizontal margins.
  view.scrollDOM.scrollTop = Math.max(0, view.lineBlockAt(start).top);
  window.setTimeout(() => {
    if (view.dom.isConnected) {
      view.dispatch({ effects: subpathFlashEffect.of(null) });
    }
  }, SUBPATH_FLASH_MS);
  return true;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface WasmBuffer {
  ptr: number;
  len: number;
}

function writeDocument(
  ex: SubpathWasmExports,
  text: string,
): WasmBuffer | null {
  const bytes = encoder.encode(text);
  const ptr = ex.fm_alloc(bytes.length);
  if (ptr === 0) return null;
  new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
  return { ptr, len: bytes.length };
}

function writeSelector(
  ex: SubpathWasmExports,
  text: string,
): WasmBuffer | null {
  const bytes = encoder.encode(text);
  const ptr = ex.wl_alloc_selector(bytes.length);
  if (ptr === 0) return null;
  new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
  return { ptr, len: bytes.length };
}

function readResult<T>(ex: SubpathWasmExports): T | null {
  const len = ex.fm_len();
  if (!len) return null;
  // Re-read the buffer: the wasm call may have grown memory.
  return JSON.parse(
    decoder.decode(new Uint8Array(ex.memory.buffer, ex.fm_ptr(), len)),
  ) as T;
}

/**
 * Thin marshalling adapter over the canonical recognizer's WASM ABI. The
 * artifact supplies `SubpathWasmExports`; every rule stays in Rust.
 */
export function createSubpathRecognizer(
  ex: SubpathWasmExports,
): CanonicalSubpathRecognizer {
  return {
    resolve(text, subpath) {
      const document = writeDocument(ex, text);
      if (!document) return null;
      const selector = writeSelector(ex, subpath);
      if (!selector) return null;
      const len = ex.wl_resolve(
        document.ptr,
        document.len,
        selector.ptr,
        selector.len,
      );
      return len > 0 ? readResult<SubpathResolution>(ex) : null;
    },
    scanOutline(text) {
      const document = writeDocument(ex, text);
      if (!document) return { headings: [], blocks: [] };
      const len = ex.wl_outline(document.ptr, document.len);
      return (
        (len > 0 ? readResult<ScannedNoteOutline>(ex) : null) ?? {
          headings: [],
          blocks: [],
        }
      );
    },
    headingLinkText(raw) {
      const document = writeDocument(ex, raw);
      if (!document) return null;
      const len = ex.wl_heading_link(document.ptr, document.len);
      return len > 0 ? readResult<string>(ex) : null;
    },
  };
}

/** Attempts before an unresolved subpath is treated as final. */
const REVEAL_ATTEMPTS = 5;

/**
 * Reveal a subpath in a view, retrying while the document/resolver settles.
 * An unresolved subpath lands at the top of the note instead of failing
 * silently.
 */
export function revealSubpathInView(
  view: EditorView,
  subpath: string,
  attempt = 0,
): void {
  const resolution = subpath
    ? findSubpathResolution(view.state, subpath)
    : null;
  if (resolution && revealSubpathRange(view, resolution.from, resolution.to)) {
    if (attempt === 0) {
      // One re-assert after render settles: the first scroll can run before
      // block widgets finish measuring.
      window.setTimeout(() => {
        if (view.dom.isConnected) revealSubpathInView(view, subpath, 1);
      }, 60);
    }
    return;
  }
  if (attempt < REVEAL_ATTEMPTS) {
    window.setTimeout(
      () => revealSubpathInView(view, subpath, attempt + 1),
      40 * (attempt + 1),
    );
    return;
  }
  view.dispatch({
    selection: { anchor: 0 },
    effects: EditorView.scrollIntoView(0, { y: "start" }),
  });
}
