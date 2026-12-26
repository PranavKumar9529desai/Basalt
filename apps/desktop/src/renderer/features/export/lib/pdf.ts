import { readingExtensions } from "@workspace/editor";
import { previewBuildModeFacet } from "@workspace/editor/live-preview";
import type { PreviewDeps } from "../../search/types";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { ExportOptions } from "../types";

const PAGE_SIZES: Record<string, { width: string; height: string }> = Object.freeze({
  A4: { width: "210mm", height: "297mm" },
  Letter: { width: "8.5in", height: "11in" },
  Legal: { width: "8.5in", height: "14in" },
});

export function buildPrintStyles(options: ExportOptions): string {
  const page = PAGE_SIZES[options.pageSize] ?? PAGE_SIZES.A4;
  const isLandscape = options.orientation === "landscape";
  const w = isLandscape ? page.height : page.width;
  const h = isLandscape ? page.width : page.height;

  const themeReset = options.includeTheme
    ? ""
    : `
    * {
      color: #000 !important;
      background: #fff !important;
      border-color: #ccc !important;
      box-shadow: none !important;
    }
    .cm-editor {
      background: #fff !important;
    }
    .cm-editor * {
      color: #000 !important;
      background: transparent !important;
    }
  `;

  return `
    @page {
      size: ${w} ${h};
      margin: 20mm 18mm 25mm 18mm;
    }
    @media print {
      body * {
        visibility: hidden;
      }
      #export-preview-container,
      #export-preview-container * {
        visibility: visible !important;
      }
      #export-preview-container {
        position: absolute;
        left: 0;
        top: 0;
        width: 100%;
      }
      ${themeReset}
    }
    #export-preview-container {
      visibility: hidden;
      font-family: var(--sat-font-prose, var(--sat-font-sans));
      font-size: ${options.fontSize}px;
      line-height: 1.7;
      color: var(--sat-text-primary, #1a1a1a);
      max-width: 100%;
      padding: 0;
    }
    #export-preview-container .cm-editor {
      background: transparent;
      height: auto !important;
      overflow: visible !important;
    }
    #export-preview-container .cm-scroller {
      overflow: visible !important;
      height: auto !important;
      font-family: inherit;
      line-height: inherit;
    }
    #export-preview-container .cm-content {
      padding: 0 !important;
      font-family: inherit;
    }
    #export-preview-container .cm-gutters {
      display: none !important;
    }
    #export-preview-container .cm-line {
      padding: 0;
    }
    #export-preview-container .cm-focused {
      outline: none !important;
    }
    /* Note embeds print as content: the interactive chrome is hidden and the
       inline 4000px clip is lifted so the whole embedded section reaches paper. */
    #export-preview-container .cm-note-embed {
      max-height: none !important;
      overflow: visible !important;
      margin: 0.5em 0 !important;
      padding: 0 !important;
      border-left: none !important;
      background: transparent !important;
    }
    #export-preview-container .cm-note-embed-fold,
    #export-preview-container .cm-note-embed-open,
    #export-preview-container .cm-note-embed-title {
      display: none !important;
    }
    #export-preview-container .cm-note-embed-body .cm-scroller {
      overflow: visible !important;
      max-height: none !important;
    }
  `;
}

const NOTE_EMBED_READY_TIMEOUT_MS = 4000;
const NOTE_EMBED_READY_INTERVAL_MS = 50;

/** The one thing the export wait needs from its container; `HTMLElement`
 *  satisfies it, and a test double can without a DOM. */
export interface NoteEmbedWaitRoot {
  querySelector(selectors: string): Element | null;
}

/**
 * Hold export until every note embed has settled. Embeds expose
 * `data-note-embed-state` (`loading` → `ready` | `fallback`); a surface with no
 * embeds resolves immediately, and a stuck embed is bounded by the timeout so a
 * broken embed cannot hang the print dialog.
 */
export async function waitForNoteEmbeds(
  container: NoteEmbedWaitRoot,
  {
    timeoutMs = NOTE_EMBED_READY_TIMEOUT_MS,
    intervalMs = NOTE_EMBED_READY_INTERVAL_MS,
  }: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (container.querySelector('[data-note-embed-state="loading"]')) {
    if (Date.now() >= deadline) return;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

export async function renderAndPrint(
  markdown: string,
  fileName: string,
  options: ExportOptions,
  deps: PreviewDeps,
  /** Note the markdown was written in: relative links, embeds and media in the
   *  exported document resolve against it, exactly as in the editor. */
  sourcePath?: string | null,
): Promise<void> {
  const container = document.createElement("div");
  container.id = "export-preview-container";

  const style = document.createElement("style");
  style.textContent = buildPrintStyles(options);
  document.head.appendChild(style);
  document.body.appendChild(container);
  const prevTitle = document.title;

  try {
    const scopedDeps = {
      ...deps,
      // The print surface renders the note's own links: open them against the
      // exported note, not whichever note happens to be active.
      onOpenLink: (link: string) => deps.onOpenLink(link, sourcePath ?? undefined),
      ...(sourcePath ? { sourcePath: () => sourcePath } : {}),
    };
    const state = EditorState.create({
      doc: markdown,
      extensions: [
        readingExtensions(scopedDeps),
        // Print/PDF is the one legitimate whole-document consumer: build every
        // block (live-preview editing surfaces are window-scoped).
        previewBuildModeFacet.of("document"),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.theme({
          "&": { height: "auto", backgroundColor: "transparent" },
          ".cm-content": { padding: "0", caretColor: "transparent" },
          ".cm-scroller": {
            overflow: "visible",
            fontFamily: "inherit",
          },
          ".cm-gutters": { display: "none" },
        }),
      ],
    });

    const view = new EditorView({ state, parent: container });

    // Wait for note embeds to settle, then for the remaining block widgets
    // (DQL, tasks, diagrams) that only have the fixed settle delay.
    await waitForNoteEmbeds(container);
    await new Promise((r) => setTimeout(r, 500));

    document.title = sanitizeFileName(fileName);
    window.print();
    view.destroy();
  } finally {
    document.title = prevTitle;
    container.remove();
    style.remove();
  }
}

/** Strip characters illegal in filenames; never let a blank name reach the print dialog. */
export function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]/g, "").trim();
  return cleaned || "Untitled";
}
